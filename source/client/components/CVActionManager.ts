/**
 * 3D Foundation Project
 * Copyright 2024 Smithsonian Institution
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

import Component, { IComponentEvent, types } from "@ff/graph/Component";
import CVMeta from "./CVMeta";
import { EActionTrigger, TActionTrigger, EActionType, TActionType, EActionPlayStyle, TActionPlayStyle, IAction } from "client/schema/meta";
import CVModel2, { IModelLoadEvent } from "./CVModel2";
import { IPointerEvent } from "@ff/scene/RenderView";
import { AnimationAction, AnimationClip, AnimationMixer, AnimationObjectGroup, Timer, LoopOnce, LoopRepeat, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { Dictionary } from "@ff/core/types";
import { Annotation, AnnotationElement } from "client/annotations/AnnotationSprite";
import CVAnnotationView from "./CVAnnotationView";
import CVSnapshots from "./CVSnapshots";
import CVSetup from "./CVSetup";
import CVScene from "./CVScene";
import CVTours from "./CVTours";
import CPulse, { IPulseContext } from "@ff/graph/components/CPulse";
import { IViewerUpdateEvent } from "./CVViewer";
import type NVNode from "../nodes/NVNode";

/** An attached action and the names of its referenced resources, for authoring views. */
export interface ITourStepAction
{
    action: IAction;
    node: NVNode;
    audioName?: string;
    annotationTitles?: string[];
    stateTitle?: string;
    targetActionName?: string;
}

////////////////////////////////////////////////////////////////////////////////

const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _quat = new Quaternion();
const _mat4 = new Matrix4();

/**
 * Component that manages scene actions.
 */
export default class CVActionManager extends Component
{
    static readonly typeName: string = "CVActionManager";

    static readonly text: string = "Actions";
    static readonly icon: string = "";

    static readonly isSystemSingleton = true;

    private _clock: Timer = new Timer();
    private _mixer: AnimationMixer = null;
    private _activeClips: {id: string, clip: AnimationAction}[] = [];
    private _direction: Dictionary<number> = {};
    private _initialOffset: Dictionary<Matrix4> = {};
    private _animMap: Dictionary<Object3D> = {};
    private _animGroups: Dictionary<AnimationObjectGroup> = {};
    private _animCache: Dictionary<Matrix4> = {};
    private _animatedNodes: Object3D[] = [];
    private _actions: {model: CVModel2, action: IAction}[] = [];
    private _enableLoadCache: Dictionary<boolean> = {};
    private _visibilityLoadCache: {annotation: Annotation, visibility: boolean}[] = [];
    private _visibilityStateCache: {annotation: Annotation, visibility: boolean}[] = [];

    private _actionQueue = [];

    protected static readonly ins = {
        reset: types.Event("Actions.Reset")
    };
    protected static readonly outs = {
        fired: types.Event("Actions.Fired")
    };

    ins = this.addInputs(CVActionManager.ins);
    outs = this.addInputs(CVActionManager.outs);

    protected get setup() {
        return this.getGraphComponent(CVSetup);
    }
    protected get viewer() {
        return this.setup.viewer;
    }
    protected get tours() {
        return this.getGraphComponent(CVTours);
    }
    protected get sceneNode() {
        return this.getSystemComponent(CVScene);
    }

    create()
    {
        super.create();

        this._mixer = new AnimationMixer(null);
        this._mixer.addEventListener( 'finished', (e) => {
            const idx = this._activeClips.findIndex((element) => element.clip === e.action);
            const finishedId = this._activeClips[idx].id;
            if(idx > -1) {
                this._activeClips.splice(idx,1);
            }

            // trigger scene bounds recalculation if needed
            if(e.action.clampWhenFinished) {
                this.sceneNode.ins.sceneTransformed.set();
            }

            // fire onEnd triggers
            this.fireOnEndTriggers(finishedId);
        });

        this.graph.components.on(CVModel2, this.onModelComponent, this);
        this.graph.components.on(CVSnapshots, this.onSnapshotsComponent, this);
        this.system.components.on(CVMeta, this.onMetaComponent, this);
        this.system.components.getArray(CVMeta).forEach(meta => meta.actions.on("update", this.refreshActions, this));
        this.system.on<IPointerEvent>("pointer-up", this.onPointerUp, this);
        this.viewer.on<IViewerUpdateEvent>("annotation-activate", this.onAnnotationActivate, this);
        this.viewer.outs.sceneLoaded.on("value", this.onSceneLoad, this);
        this.tours.outs.stepIndex.on("value", this.onTourStep, this);
        this.tours.ins.enabled.on("value", this.onTourEnabled, this);
    }

    dispose()
    {
        this.tours.ins.enabled.off("value", this.onTourEnabled, this);
        this.tours.outs.stepIndex.off("value", this.onTourStep, this);
        this.viewer.outs.sceneLoaded.off("value", this.onSceneLoad, this);
        this.viewer.off<IViewerUpdateEvent>("annotation-activate", this.onAnnotationActivate, this);
        this.system.off<IPointerEvent>("pointer-up", this.onPointerUp, this);
        this.system.components.getArray(CVMeta).forEach(meta => meta.actions.off("update", this.refreshActions, this));
        this.system.components.off(CVMeta, this.onMetaComponent, this);
        this.graph.components.off(CVSnapshots, this.onSnapshotsComponent, this);
        this.graph.components.off(CVModel2, this.onModelComponent, this);

        this._clock = null;
        this._mixer = null;
        this._actions.length = 0;
        this._visibilityLoadCache.length = 0;
        this._visibilityStateCache.length = 0;
        this._animatedNodes.length = 0;
        
        Object.keys(this._animMap).forEach(( key ) => this._animMap[key] = null);
        Object.keys(this._animCache).forEach(( key ) => this._animCache[key] = null);
        
        super.dispose();
    }

    update()
    {
        const { ins, outs } = this;

        if (ins.reset.changed) {
            this._mixer.stopAllAction();
            this.restoreAnimationState(true);
            Object.keys(this._direction).forEach(key => delete this._direction[key]);
            this._activeClips.length = 0;

            // reset visibilities
            this._visibilityLoadCache.forEach(anno => anno.annotation.set("visible", anno.visibility));

            // reset action enabled states
            this._actions.forEach((entry) => entry.action.enabled = this._enableLoadCache[entry.action.id])

            // retrigger scene load actions
            this.onSceneLoad();
        }
        return true;
    }

    stopAction(action: IAction) {
        if(action.type == EActionType[EActionType.PlayAnimation] as TActionType) {
            const idx = this._activeClips.findIndex((element) => element.id === action.id);    
            if(idx > -1) {
                this._activeClips[idx].clip.stop();
                this._activeClips.splice(idx,1);
            }
        }
    }

    protected refreshActions() {
        this._actions.length = 0;
        this.getSystemComponents(CVMeta).forEach((meta) => {
            const model = meta.node.getComponent(CVModel2, true);
            if(model) {
                this._actions.push(...(meta.actions.items.map(action => ({model: model, action: action}))));
            }
        });
    }

    /** Collect actions on the selected tour step across all owners, including disabled actions. */
    getTourStepActions(): ITourStepAction[]
    {
        const step = this.tours.activeStep;
        if (!step) {
            return [];
        }

        const metas = this.getGraphComponents(CVMeta);
        const setup = this.setup;
        const entries: ITourStepAction[] = [];

        metas.forEach(meta => {
            meta.actions.items.forEach(action => {
                if (action.trigger !== "OnTourStep" || action.triggerDetail !== step.id) {
                    return;
                }

                const entry: ITourStepAction = { action, node: meta.node as NVNode };
                switch (action.type) {
                    case "PlayAudio":
                        entry.audioName = setup.audio.getAudioList().find(clip => clip.id === action.audioId)?.name;
                        break;
                    case "ShowAnnotation":
                    case "HideAnnotation":
                    case "ToggleAnnotation": {
                        const view = meta.getComponent<CVAnnotationView>("CVAnnotationView", true);
                        entry.annotationTitles = action.actionAnnoId?.split("\x1F").filter(Boolean).map(id =>
                            view?.getAnnotations().find(annotation => annotation.id === id)?.title);
                        break;
                    }
                    case "StateChange":
                        entry.stateTitle = setup.snapshots.deltaStates.find(state => state.id === action.stateId)?.title;
                        break;
                    case "EnableAction":
                    case "DisableAction":
                        entry.targetActionName = metas.map(meta => meta.actions.get(action.actionTargetId)).find(Boolean)?.name;
                        break;
                }
                entries.push(entry);
            });
        });

        return entries;
    }

    getSyncTime(id: string) : number {
        const audioAction = this._actions.find(element => element.action.audioId === id)?.action;
        const action = this._activeClips.find(element => element.clip.getClip().name === audioAction.syncWith);
        return action === undefined ? undefined : action.clip.time;
    }

    protected onPointerUp(event: IPointerEvent)
    {
        if (!event.isPrimary || event.isDragging || this.setup.tape.ins.enabled.value) {
            return;
        }

        if (event.component && event.component.is(CVModel2)) {
            // Don't allow triggering events through an annotation
            const annotationClick = event.originalEvent.composedPath().slice(0,5).some((elem) => elem instanceof AnnotationElement);
            if(annotationClick) {
                return;
            }
            
            const meta = event.component.node.getComponent(CVMeta, true);
            if(meta) { 
                const clickActions = meta.actions.items.filter(item => item.trigger == EActionTrigger[EActionTrigger.OnClick] as TActionTrigger);
                if(clickActions.length > 0) {
                    clickActions.forEach((action) => {
                        this.playAction(event.component as CVModel2, action);
                    });
                }
            }
        }
    }

    tick(context: IPulseContext) : boolean
    {   
        this._clock.update(context.time.getTime());
        const delta = this._clock.getDelta();

        if(this._activeClips.length > 0) {
            this._mixer.update(delta);
            return true;
        }

        return false;
    }

    protected onModelComponent(event: IComponentEvent<CVModel2>)
    {
        const component = event.object;

        if (event.add) {
            component.on<IModelLoadEvent>("model-load", (event) => this.onModelLoad(event, component), this);
        }
        else if (event.remove) {
            component.off<IModelLoadEvent>("model-load", (event) => this.onModelLoad(event, component), this);
        }
        // A model's actions are in the meta on its node. That meta may have been
        // loaded before the model was added (as in NVNode.fromDocument), in which
        // case its "update" refresh skipped this node.
        this.refreshActions();
    }

    protected onMetaComponent(event: IComponentEvent<CVMeta>)
    {
        if (event.add) {
            // No refresh needed: a new meta has no actions yet,
            // and loading them emits "update".
            event.object.actions.on("update", this.refreshActions, this);
        }
        else if (event.remove) {
            event.object.actions.off("update", this.refreshActions, this);
            this.refreshActions();
        }
    }

    protected onSnapshotsComponent(event: IComponentEvent<CVSnapshots>)
    {
        const component = event.object;

        if (event.add) {
            component.outs.end.on("value", this.onTransitionEnd, this);
            component.ins.recall.on("value", this.onTransitionEnd, this);
        }
        else if (event.remove) {
            component.ins.recall.off("value", this.onTransitionEnd, this);
            component.outs.end.off("value", this.onTransitionEnd, this);
        }
    }

    protected onModelLoad(event: IModelLoadEvent, component: CVModel2)
    {
        // Initialize animation map
        const model = component.node.getComponent(CVModel2, true)
        model.object3D.traverse(object => {
            if (object.animations.length > 0) {
                object.animations.forEach((anim) => {
                    this._animMap[model.node.id + anim.name] = object;
                })
            }
        });
    }

    protected onSceneLoad() 
    {
        this._visibilityLoadCache.length = 0;
        this.getGraphComponents(CVModel2).forEach((model) => {
            
            const meta = model.node.getComponent(CVMeta, true);
            if(meta) {
                // Start onload animations
                const loadActions = meta.actions.items.filter(item => item.trigger == EActionTrigger[EActionTrigger.OnLoad] as TActionTrigger);
                if(loadActions.length > 0) {
                    loadActions.forEach((action) => {
                        if(action.type !== EActionType[EActionType.PlayAudio] as TActionType) {
                            this.playAction(model, action);
                        }
                    });
                }

                // Cache annotation visibility and action enabled state
                meta.actions.items.forEach((action) => {
                    if(action.type == EActionType[EActionType.ShowAnnotation] as TActionType
                        || action.type == EActionType[EActionType.HideAnnotation] as TActionType
                        || action.type == EActionType[EActionType.ToggleAnnotation] as TActionType) {
                        const annotation = model.getComponent(CVAnnotationView).getAnnotationById(action.actionAnnoId);
                        if(annotation && !this._visibilityLoadCache.some(entry => entry.annotation.id === annotation.id)) {
                            this._visibilityLoadCache.push({annotation: annotation, visibility: annotation.data.visible});
                        }
                    }

                    this._enableLoadCache[action.id] = action.enabled;
                });
            }
        });

        this.refreshActions();
    }

    protected onAnnotationActivate() 
    {
        const id = this.viewer.ins.activeAnnotation.value;

        if(id.length === 0 || this.ins.reset.changed) {
            return;
        }

        this.getGraphComponents(CVMeta).forEach((meta) => {
            const actions = meta.actions.items.filter(item => {return id.length > 0 && item.annotationId == id});
            if(actions.length > 0) {
                actions.forEach((action) => {
                    if(action.type == EActionType[EActionType.PlayAudio] as TActionType) {
                        this.playAction(null, action);
                    }
                    else {
                        const model = meta.node.getComponent(CVModel2);
                        const annotation = model.getComponent(CVAnnotationView).getAnnotationById(id);
                        if(annotation.data.viewId) {
                            // Queue up animations for annos that have views so we can chain the transitions
                            this._actionQueue.push({model: model, action: action});
                        }
                        else {
                            this.playAction(model, action);
                        }
                    }
                });
            }
        });
    }

    protected onTourStep() 
    {
        if(this.tours.activeTour) {
            // Set any currently active or queued animations to their finish state
            const queueCount = this._actionQueue.length;
            for(let i=0; i<queueCount; i++) {
                const action = this._actionQueue.pop();
                this.playAction(action.model, action.action);
            }
            this._activeClips.forEach(item => {
                item.clip.time = item.clip.timeScale > 0 ? item.clip.getClip().duration : 0;
            });
            const machine = this.setup.snapshots;
            if(machine.deltaStates.some(state => state.id === machine.ins.id.value)) {
                machine.endTween();
            }

            const tour = this.tours.title;                  // DEPRECATED SUPPORT - REMOVE IN v0.64
            const step = this.tours.outs.stepIndex.value;   // DEPRECATED SUPPORT - REMOVE IN v0.64

            const stepId = this.tours.activeStep?.id;
            
            this.getGraphComponents(CVMeta).forEach((meta) => {
                const actions = meta.actions.items.filter(action => {return action.trigger === EActionTrigger[EActionTrigger.OnTourStep] as TActionTrigger
                    && ((action.triggerDetail?.split("\x1F")[0] === tour && action.triggerDetail?.split("\x1F")[1] === (step+1).toString())  // DEPRECATED SUPPORT - REMOVE IN v0.64
                    || action.triggerDetail === stepId)
                });
                if(actions.length > 0) {
                    actions.forEach((action) => {
                        if(action.type !== EActionType[EActionType.PlayAudio] as TActionType) {
                            const model = meta.node.getComponent(CVModel2);
                            this._actionQueue.push({model: model, action: action}); // queue actions to play when tour transition ends
                        }
                        /*else if(action.type == EActionType[EActionType.PlayAudio] as TActionType) {
                            this.setup.audio.play(action.audioId, true);
                        }*/
                    });
                }
            });
        }
    }

    protected onTourEnabled()
    {
        Object.keys(this._direction).forEach(key => delete this._direction[key]);
        this._actionQueue.length = 0;

        const toursEnabled = this.tours.ins.enabled.value;
        if(toursEnabled) {
            this.cacheAnimationState();
            this._mixer.stopAllAction();
            this.restoreAnimationState(true);

            // cache visibilities
            this.getGraphComponents(CVAnnotationView).forEach(view => {         
                view.getAnnotations().forEach(annotation => {
                    this._visibilityStateCache.push({annotation: annotation, visibility: annotation.data.visible});
                });
            });           
        }
        else {
            this._activeClips.length = 0;
            this._mixer.stopAllAction();
            this.restoreAnimationState();

            // reset visibilities
            this._visibilityStateCache.forEach(anno => anno.annotation.set("visible", anno.visibility));
            this._visibilityStateCache.length = 0;
        }
    }

    protected onTransitionEnd() 
    {
        // Handle playing animations queued up during snapshot tweens
        while(this._actionQueue.length > 0) {
            const action = this._actionQueue.pop();
            this.playAction(action.model, action.action);
        }
    }

    protected playAction(model: CVModel2, action: IAction)
    {
        // Don't play disabled actions
        if(!action.enabled) {
            return;
        }

        // Don't allow user-facing triggers during a tour
        if(this.setup.tours.ins.enabled.value &&
            (action.trigger == EActionTrigger[EActionTrigger.OnClick] as TActionTrigger ||
            action.trigger == EActionTrigger[EActionTrigger.OnAnnotation] as TActionTrigger)) {
            return;
        }

        if(action.type == EActionType[EActionType.PlayAudio] as TActionType) {
            this.setup.audio.play(action.audioId, true);
        }
        else if(action.type == EActionType[EActionType.PlayAnimation] as TActionType) {
            // Don't retrigger looping actions
            if(action.style === EActionPlayStyle[EActionPlayStyle.Loop] as TActionPlayStyle &&
                this._activeClips.some(clip => clip.id === action.id)) {
                return;
            }

            this.playAnimation(model, action);
        }
        else if(action.type == EActionType[EActionType.HideAnnotation] as TActionType ||
            action.type == EActionType[EActionType.ShowAnnotation] as TActionType ||
            action.type == EActionType[EActionType.ToggleAnnotation] as TActionType) {
            this.setAnnotationVisibility(model, action);
        }
        else if(action.type == EActionType[EActionType.StateChange] as TActionType) {
            const machine = this.setup.snapshots;
            // The state may not have been chosen yet, or may have been deleted
            if(!machine.deltaStates.some(state => state.id === action.stateId)) {
                console.warn(`action '${action.name}' has no state to change to`);
                return;
            }
            if(machine.outs.tweening.value) {
                // If this state change is already in progress, don't retrigger
                if(machine.ins.id.value === action.stateId) {
                    return;
                }
                // If a different state change is in progress, push it to the end before triggering the new one
                else if(machine.deltaStates.some(state => state.id === machine.ins.id.value)) {
                    machine.endTween();
                }
            }

            machine.addIns.deltaID.setValue(action.stateId);
            machine.addIns.activateDelta.set();
            machine.outs.end.once("value", () => this.fireOnEndTriggers(action.id));
        }
        else if(action.type == EActionType[EActionType.EnableAction] as TActionType ||
            action.type == EActionType[EActionType.DisableAction] as TActionType) {
            const targetAction = this._actions.find(element => element.action.id === action.actionTargetId)?.action;
            if(targetAction) {
                targetAction.enabled = action.type == EActionType[EActionType.EnableAction] as TActionType;
            }
            else {
                console.warn("Specified action not found.");
            }
        }

        this.outs.fired.set();

        // fire onBegin triggers
        const onBeginTriggers = this._actions.filter(element => element.action.trigger === EActionTrigger[EActionTrigger.OnActionBegin] as TActionTrigger
            && element.action.triggerDetail === action.id);
        onBeginTriggers.forEach(trigger => this.playAction(trigger.model, trigger.action));
    }


    protected playAnimation(component: CVModel2, action: IAction) 
    {
        const mesh = this._animMap[component.node.id + action.animation];

        if(!mesh) {
            console.warn("No playable animation found!");
            return;
        }

        const groupId = mesh.id+action.id;
        const meshParent = component.object3D;
        const annotations = component.node.getComponent(CVAnnotationView).object3D;

        //** This is very hacky, but necessary due to the baked nature of annotation transforms.    */
        //** Fixing this would likely mean breaking any backwards compatibility with annotations... */
        {
            // insert new annotation offset nodes
            if(!this._initialOffset[mesh.id]) {
                annotations.parent.add(new Object3D().add(new Object3D().add(annotations)));
                annotations.parent.name = mesh.name;
                annotations.parent.parent.matrixAutoUpdate = false;

                // initialize as we can't assume that all channels are animated
                annotations.parent.position.copy(mesh.position);
                annotations.parent.rotation.copy(mesh.rotation);

                this._initialOffset[mesh.id] = new Matrix4().copy(mesh.matrix);        
            }
            if(!this._animGroups[groupId]) {
                this._animGroups[groupId] = new AnimationObjectGroup(mesh, annotations.parent);
                if(!this.tours.ins.enabled.value && !this._animatedNodes.includes(mesh)) {
                    this._animatedNodes.push(...[mesh, annotations.parent]);
                }
            }
            mesh.matrixAutoUpdate = true;

            // add offset to remove baked transforms
            meshParent.matrix.decompose(_vec3a, _quat, _vec3b);
            _vec3a.multiplyScalar(1/_vec3b.x);
            _vec3b.setScalar(1);
            annotations.matrix.compose(_vec3a, _quat, _vec3b).invert();
            annotations.matrix.premultiply(_mat4.copy(this._initialOffset[mesh.id]).invert()) // include potential base mesh offset

            // re-add transforms
            annotations.parent.parent.matrix.copy(meshParent.matrix);
            annotations.parent.parent.matrixWorldNeedsUpdate = true;
        }
        
        const clip = this._mixer.clipAction(AnimationClip.findByName(mesh.animations, action.animation), this._animGroups[groupId]);

        if(clip && !clip.isRunning()) {
            clip.reset();
            // handle ping-pong directions
            if(action.style == EActionPlayStyle[EActionPlayStyle.PingPong] as TActionPlayStyle) {
                const clipName = clip.getClip().name+action.id;
                clip.clampWhenFinished = true;
                if(Object.keys(this._direction).includes(clipName)) {
                    this._direction[clipName] *= -1;
                }
                else {
                    this._direction[clipName] = 1;
                }
                clip.timeScale = this._direction[clipName] * action.speed;
                clip.time = clip.timeScale > 0 ? 0 : clip.getClip().duration;
            }
            else {
                clip.time = action.speed < 0 ? clip.getClip().duration : 0;
                clip.timeScale = action.speed;
                clip.clampWhenFinished = action.clamp;
            }

            const isLooping = (action.style == EActionPlayStyle[EActionPlayStyle.Loop] as TActionPlayStyle)

            isLooping ? clip.setLoop(LoopRepeat, Infinity) : clip.setLoop(LoopOnce, 1);
            clip.play();
            this._activeClips.some((element) => element.id === action.id) ? null : this._activeClips.push({id: action.id, clip: clip});
        }
    }

    protected setAnnotationVisibility(model: CVModel2, action: IAction)
    {
        const view = model.getComponent(CVAnnotationView);
        const annotations = action.actionAnnoId?.length ? action.actionAnnoId.split("\x1F").filter(Boolean).map(id => view.getAnnotationById(id)) : [];

        annotations.forEach(annotation => {
            const isVisible = action.type == EActionType[EActionType.ToggleAnnotation] as TActionType ?
                !annotation.data.visible : action.type == EActionType[EActionType.ShowAnnotation] as TActionType;
            annotation?.set("visible", isVisible);
            view.updateAnnotation(annotation, true);
        });
    }

    protected fireOnEndTriggers(actionID: string) {
        const onEndTriggers = this._actions.filter(element => element.action.trigger === EActionTrigger[EActionTrigger.OnActionEnd] as TActionTrigger
            && element.action.triggerDetail === actionID);
        onEndTriggers.forEach(trigger => this.playAction(trigger.model, trigger.action));
    }

    protected cacheAnimationState() {
        // push active clips to their end before caching
        this._activeClips.forEach(item => {
            item.clip.time = item.clip.timeScale > 0 ? item.clip.getClip().duration : 0;
        });
        this._activeClips.length = 0;
        this.getMainComponent(CPulse).pulse(Date.now());

        this._animatedNodes.forEach((node) => {
            this._animCache[node.id] ??= new Matrix4();
            this._animCache[node.id].copy(node.matrix);
        })
    }

    protected restoreAnimationState(isDefault: boolean = false) {
        this._animatedNodes.forEach((node, idx) => {
            const cache = !isDefault ? this._animCache : this._initialOffset
            const cachedMatrix = cache[node.id] ?? cache[this._animatedNodes[idx-1].id];  // when restoring defaults, annotation offset equals the mesh offset
            node.matrix.copy(cachedMatrix);
            node.setRotationFromMatrix(node.matrix);
            node.position.setFromMatrixPosition(node.matrix);
            node.scale.setFromMatrixScale(node.matrix);
            node.matrixWorldNeedsUpdate = true;
            
            if(!this._initialOffset[node.id]) {
                if(isDefault) {
                    this._animatedNodes[idx-1].parent.parent.matrix.decompose(_vec3a, _quat, _vec3b);
                    _vec3a.multiplyScalar(1/_vec3b.x);
                    _vec3b.setScalar(1);
                    node.children[0].matrix.compose(_vec3a, _quat, _vec3b).invert();
                    node.children[0].matrix.premultiply(_mat4.copy(cachedMatrix).invert()) // include potential base mesh offset
                    node.children[0].matrix.multiplyScalar(1/_vec3b.x);

                    node.children[0].setRotationFromMatrix(node.children[0].matrix);
                    node.children[0].position.setFromMatrixPosition(node.children[0].matrix);
                }

                isDefault ? node.parent.matrix.identity() : node.parent.matrix.copy(this._animatedNodes[idx-1].parent.parent.matrix);
                node.parent.updateMatrixWorld(true);
            }
        })
    }

    // To save/load future configuration options
    fromData() {}
    toData() { return null; }
}
