/**
 * 3D Foundation Project
 * Copyright 2025 Smithsonian Institution
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { Dictionary } from "@ff/core/types";
import Component from "@ff/graph/Component";
import CTweenMachine, { EEasingCurve, IDeltaState, ITargetEntry, ITweenState } from "@ff/graph/components/CTweenMachine";
import CLight from "@ff/scene/components/CLight";

import { IObjectEvent } from "@ff/core/ObjectRegistry";

import { ISnapshots } from "client/schema/setup";

import CVSetup from "./CVSetup";
import CVModel2 from "./CVModel2";
import Property, { types } from "@ff/graph/Property";
import CVTours from "./CVTours";
import CVAnnotationView from "./CVAnnotationView";
import CVScene from "./CVScene";
import { nearestCameraOrbit } from "client/utils/CameraTransition";

////////////////////////////////////////////////////////////////////////////////

export { EEasingCurve };

export default class CVSnapshots extends CTweenMachine
{
    static readonly typeName: string = "CVSnapshots";

    targetFeatures: Dictionary<boolean> = {};
    deltaStates: IDeltaState[] = [];
    private _deltaTargetCache: ITargetEntry[] = null;

    protected static readonly snapshotAddIns = {
        deltaID: types.String("Snapshot.deltaID"),
        activateDelta: types.Event("Snapshot.activateDelta"),
    };

    addIns = this.addInputs(CVSnapshots.snapshotAddIns);

    create()
    {
        super.create();

        const setup = this.getGraphComponent(CVSetup);

        Object.keys(setup.featureMap).forEach(name => {
            this.targetFeatures[name] = false;
        });

        this.targetFeatures["models"] = false;
        this.targetFeatures["lights"] = false;

        this.initializeTargetFeatures();

        this.graph.components.on(CLight, this.onLightComponentEvent, this);
    }

    update(context): boolean
    {
        const addIns = this.addIns;

        if (addIns.activateDelta.changed) {
            this.activateStateChange();
        }

        super.update(context);
        return true;
    }

    /** Enter or leave authored views using a short arc, ending on the saved turn. */
    tweenToView(stateId: string, secondsElapsed: number)
    {
        const state = this.getState(stateId);
        return state ? this.startViewTween(state, secondsElapsed) : false;
    }

    /** Annotation playback in both Explorer and the editor uses the same timing. */
    tweenToAnnotationView(viewId: string, secondsElapsed: number, annotationId: string)
    {
        const state = this.getState(viewId);
        if (!state) {
            return false;
        }
        const navigation = this.getGraphComponent(CVSetup).navigation;
        navigation.ins.autoRotation.setValue(false);
        navigation.ins.isInUse.setValue(true);
        navigation.setChanged(true);
        const values = state.values.slice();
        const activeId = this.getGraphComponent(CVSetup).viewer.ins.activeAnnotation;
        const index = this.targets.findIndex(target => target.property === activeId);
        if (index >= 0) {
            values[index] = annotationId;
        }
        return this.startViewTween({ ...state, values }, secondsElapsed, true);
    }

    private startViewTween(state: ITweenState, secondsElapsed: number, annotationView = false)
    {
        const navigation = this.getGraphComponent(CVSetup).navigation;
        const { orbit, minOrbit, maxOrbit } = navigation.ins;
        const current = this.getCurrentValues();
        const values = state.values.slice();
        const orbitIdx = this.targets.findIndex(target => target.property === orbit);
        let angleDistance = 0;
        if (orbitIdx >= 0 && values[orbitIdx] != null) {
            // Rebase only the captured start. The endpoint must retain its authored
            // winding, otherwise the following tour step can lose complete turns.
            current[orbitIdx] = nearestCameraOrbit(values[orbitIdx], current[orbitIdx], minOrbit.value, maxOrbit.value);
            angleDistance = values[orbitIdx].reduce((sum, angle, axis) => sum + Math.abs(angle - current[orbitIdx][axis]), 0);
        }

        let duration = state.duration;
        if (annotationView) {
            // Include all positional camera channels, including future ones (e.g. pivot).
            const distance = this.targets.reduce((sum, target, index) => {
                if (target.property === orbit || !target.isNumber || !target.isArray
                    || !navigation.snapshotProperties.includes(target.property)
                    || values[index] == null) {
                    return sum;
                }
                return sum + Math.hypot(...values[index].map((value, axis) => value - current[index][axis]));
            }, 0);
            const bounds = this.getGraphComponent(CVScene).outs.boundingRadius.value;
            const relativeDistance = distance === 0 ? 0 : bounds > 0 ? distance / bounds : Infinity;
            duration = Math.min(Math.max(angleDistance / 180, relativeDistance, 0.3), 1.5);
        }

        // Preserve saved states, including delta paths needed by endTween().
        return this.startTween({ ...state, values, duration }, secondsElapsed, current);
    }

    cancelTween()
    {
        super.cancelTween();
        this.addIns.activateDelta.changed = false;
        this.restoreDeltaTargets();
    }

    private restoreDeltaTargets()
    {
        if (this._deltaTargetCache) {
            this.targets = this._deltaTargetCache;
            this._deltaTargetCache = null;
        }
    }

    initializeTargetFeatures()
    {
        const features = this.targetFeatures;
        Object.keys(features).forEach(key => features[key] = false);
        features["navigation"] = true;
        features["reader"] = true;
        features["viewer"] = true;

        this.updateTargets();
    }

    updateTargets()
    {
        const features = this.targetFeatures;
        const setup = this.getGraphComponent(CVSetup);

        Object.keys(features).forEach(name => {
            const component = setup[name];
            const shouldInclude = features[name];

            if (component) {
                this.updateComponentTarget(component, shouldInclude);
            }
        });

        const models = this.getGraphComponents(CVModel2);
        models.forEach(model => {
            this.updateComponentTarget(model.transform, !!features["models"]);
            this.updateComponentTarget(model, !!features["models"]);

            // Handle properties getting added to annotation views after initial setup
            model.getComponent(CVAnnotationView).getAnnotations().forEach(anno => {
                if(anno.data.viewId) {
                    const values = this.states[anno.data.viewId]?.values;
                    if(values) {
                        this.keepCameraValues(values);
                    }
                    else {
                        console.warn("Unknown view state for anno: " + anno.title);
                    }
                }
            });
        });

        const lights = this.getGraphComponents(CLight);
        lights.forEach(light => {
            this.updateComponentTarget(light.transform, !!features["lights"]);
            this.updateComponentTarget(light, !!features["lights"])
        });

        /*
        this.targets.forEach((target, index) => {
            const component = target.property.group.linkable as Component;
            console.log("CVSnapshot.updateTargets - target #%s, component: %s, property: %s",
                index, component.displayName, target.property.path);
        });
         */
    }

    /**
     * Sets all non-camera values to null so they are skipped when tweening.
     * Used for annotation views, which should only affect the camera.
     * @param values Values for the current targets.
     */
    keepCameraValues(values: any[]): any[]
    {
        const cameraProperties = this.getGraphComponent(CVSetup).navigation.snapshotProperties;
        this.targets.forEach((target, idx) => {
            if (!cameraProperties.includes(target.property)) {
                values[idx] = null;
            }
        });
        return values;
    }

    /**
     * Makes sure a state change that moves the camera also sets the pivot point,
     * otherwise orbit and offset would be applied relative to the current pivot.
     * @param delta State change to complete.
     * @param pivot Pivot value to use if the state change doesn't have one. Defaults to the current pivot.
     */
    addDeltaPivot(delta: IDeltaState, pivot?: number[])
    {
        const { orbit, offset, pivot: pivotProperty } = this.getGraphComponent(CVSetup).navigation.ins;
        const path = (property: Property) => property.group.linkable.id + "/" + property.key;

        if (delta.paths.includes(path(pivotProperty))) {
            return;
        }
        if (delta.paths.includes(path(orbit)) || delta.paths.includes(path(offset))) {
            delta.paths.push(path(pivotProperty));
            delta.values.push((pivot || pivotProperty.value).slice());
        }
    }

    protected activateStateChange()
    {
        // don't process an active delta state change if one is already in progress
        if(this.outs.tweening.value) {
            return;
        }
        
        const id = this.addIns.deltaID.value;
        const state = this.getState(id) as IDeltaState;
        if (!state?.paths) {
            console.warn(`no state change with id '${id}'`);
            return;
        }
        this._deltaTargetCache = this.targets;
        this.targets = [];
        state.paths.forEach(path => {
            const pathTokens = path.split('/');
            const property = this.getProperty(pathTokens[0], pathTokens[1]);
            
            const isNumber = property.type === "number" && !property.schema.options;
            const isArray = property.isArray();
            this.targets.push({ property, isNumber, isArray });
        });
        
        this.ins.id.setValue(id);
        this.ins.tween.set();

        this.outs.end.once("value", this.restoreDeltaTargets, this);
    }

    protected onLightComponentEvent = (event: IObjectEvent<CLight>) => {
        const light = event.object;

        if (event.add) {
            const include = !!this.targetFeatures["lights"]
            this.updateComponentTarget(light.transform, include);
            this.updateComponentTarget(light, include);
        }
        else if (event.remove) {
            this.updateComponentTarget(light.transform, false);
            this.updateComponentTarget(light, false);
        }
    }

    protected updateComponentTarget(component: Component, include: boolean)
    {
        const snapshotProperties = component?.["snapshotProperties"] as Property[];
        if (!snapshotProperties) {
            return;
        }

        snapshotProperties.forEach(property => {
            const isSerializable = (property.type !== "object" && !property.schema.event) || property.schema.semantic === "datetime";
            if (isSerializable) {
                const isIncluded = this.hasTargetProperty(property);
                if (include && !isIncluded) {
                    this.addTargetProperty(property);
                }
                else if (!include && isIncluded) {
                    this.removeTargetProperty(property);
                }
            }
        });
    }

    fromData(data: ISnapshots, pathMap: Map<string, Component>)
    {
        this.clear();

        const ins = this.ins;
        const features = this.targetFeatures;
        const keys = Object.keys(features);

        if (data.features) {
            keys.forEach(key => features[key] = data.features.indexOf(key) >= 0);
        }
        else {
            this.initializeTargetFeatures();
        }

        const missingTargets = new Set<number>();

        data.targets.forEach((target, index) => {
            const slashIndex = target.lastIndexOf("/");
            const componentPath = target.substr(0, slashIndex);
            const propertyKey = target.substr(slashIndex + 1);

            const component = pathMap.get(componentPath);
            const property = component ? component.ins[propertyKey] : null;

            if (!property) {
                console.warn(`missing snapshot target property for '${target}'`);
                missingTargets.add(index);
            }
            else {
                this.addTargetProperty(property);
            }
        });

        data.states.forEach(state => {
            if(state.id !== CVTours.sceneSnapshotId) {
                this.setState({
                    id: state.id,
                    curve: EEasingCurve[state.curve] ?? ins.curve.schema.preset,
                    duration: state.duration ?? ins.duration.schema.preset,
                    threshold: state.threshold ?? ins.threshold.schema.preset,
                    values: state.values.filter((value, index) => !missingTargets.has(index)),
                });

                if("paths" in state) {
                    const delta = this.getState(state.id) as IDeltaState;
                    delta.title = state.title;
                    delta.paths = state.paths.map(path => {
                        const idx = path.lastIndexOf("/");
                        const parts = [path.slice(0, idx), path.slice(idx+1)];
                        const component = pathMap.get(parts[0]);
                        if(!component) {
                            throw new Error(`registered state change component not found for path: '${parts[0]}'`);
                        }
                        return component.id + "/" + parts[1];
                    });
                    // state changes saved before the orbit pivot existed are relative to the origin
                    this.addDeltaPivot(delta, [ 0, 0, 0 ]);
                    this.deltaStates.push(delta);
                }
            }
        });

        // Camera states saved before the orbit pivot existed are relative to the origin
        const { orbit, pivot } = this.getGraphComponent(CVSetup).navigation.ins;
        if (this.hasTargetProperty(orbit) && !this.hasTargetProperty(pivot)) {
            this.addTargetProperty(pivot);
            const pivotIdx = this.targets.length - 1;
            Object.keys(this.states).forEach(key => {
                const state = this.states[key];
                if ("paths" in state) {
                    // state change values follow their paths, not the targets
                    state.values.pop();
                }
                else {
                    state.values[pivotIdx] = [ 0, 0, 0 ];
                }
            });
        }
    }

    /** Ids of the states tour steps and annotation views use. */
    protected getUsedStateIds(): Set<string>
    {
        const ids = new Set<string>();
        this.getComponent(CVTours).tours.forEach(tour => tour.steps.forEach(step => ids.add(step.id)));
        this.getGraphComponents(CVAnnotationView).forEach(view => view.getAnnotations().forEach(annotation => {
            if (annotation.data.viewId) {
                ids.add(annotation.data.viewId);
            }
        }));
        // the scene's state changes, which actions may play
        this.deltaStates.forEach(state => ids.add(state.id));
        return ids;
    }

    toData(pathMap: Map<Component, string>): ISnapshots | null
    {
        const ins = this.ins;
        const features = this.targetFeatures;
        const usedIds = this.getUsedStateIds();

        const data: ISnapshots = {
            features: Object.keys(features).filter(key => features[key]),

            targets: this.targets.map(target => {
                const component = target.property.group.linkable as Component;
                const key = target.property.key;
                const componentPath = pathMap.get(component);
                if (!componentPath) {
                    //Array.from(pathMap).forEach(entry => console.log(entry[1], entry[0].displayName));
                    throw new Error(`snapshot path not registered for component '${component.displayName}'`);
                }
                return componentPath + "/" + key;
            }),
            // only the states tour steps, annotation views and state changes use: not those left behind, nor the scene kept during a tour
            states: Object.keys(this.states).filter(key => usedIds.has(key)).map(key => {
                const state = this.states[key];
                const data: any = { id: state.id, values: state.values };
                if (state.curve !== ins.curve.schema.preset) {
                    data.curve = EEasingCurve[state.curve];
                }
                if (state.duration !== ins.duration.schema.preset) {
                    data.duration = state.duration;
                }
                if (state.threshold !== ins.threshold.schema.preset) {
                    data.threshold = state.threshold;
                }
                if ("paths" in state) {
                    const delta = state as IDeltaState;
                    if(delta.paths.length > 0) {
                        data.paths = delta.paths.map(path => {
                            const parts = path.split('/');
                            const component = this.getComponentById(parts[0]);
                            const compPath = pathMap.get(component);
                            if (!compPath) {
                                throw new Error(`snapshot path not registered for state change '${component.displayName}'`);
                            }
                            return compPath + "/" + parts[1];
                        });
                        data.title = delta.title;
                    }
                }
                return data;
            }),
        };

        if (data.targets.length > 0 && data.states.length > 0) {
            return data;
        }

        return null;
    }
}
