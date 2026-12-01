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

import { Box3, Quaternion, Vector3 } from "three";

import math from "@ff/core/math";
import { easingFunctions } from "@ff/core/easing";
import CObject3D, { Node, types } from "@ff/scene/components/CObject3D";

import CameraController, { EControllerMode } from "@ff/three/CameraController";
import { IKeyboardEvent, IPointerEvent, ITriggerEvent } from "@ff/scene/RenderView";
import CScene, { IRenderContext } from "@ff/scene/components/CScene";
import CTransform, { ERotationOrder } from "@ff/scene/components/CTransform";
import { EProjection } from "@ff/three/UniversalCamera";

import { ENavigationType, TNavigationType, INavigation } from "client/schema/setup";

import CVScene from "./CVScene";
import CVAssetManager from "./CVAssetManager";
import CVARManager from "./CVARManager";
import CVModel2 from "./CVModel2";
import { getMeshTransform } from "client/utils/Helpers";
import PivotMarker from "client/utils/PivotMarker";

////////////////////////////////////////////////////////////////////////////////

export { EProjection };

export enum EViewPreset { Left, Right, Top, Bottom, Front, Back, None };
export enum EKeyNavMode { Orbit, Zoom, Pan };

const _orientationPresets = [];
_orientationPresets[EViewPreset.Left] = [ 0, -90, 0 ];
_orientationPresets[EViewPreset.Right] = [ 0, 90, 0 ];
_orientationPresets[EViewPreset.Front] = [ 0, 0, 0 ];
_orientationPresets[EViewPreset.Back] = [ 0, 180, 0 ];
_orientationPresets[EViewPreset.Top] = [ -90, 0, 0 ];
_orientationPresets[EViewPreset.Bottom] = [ 90, 0, 0 ];


const _vec3 = new Vector3();
const _quatIdentity = new Quaternion();
const _quat = new Quaternion();

/** Camera turning from its current view direction to face a new pivot point */
interface IPivotAnimation
{
    start: number;
    duration: number;
    /** camera position */
    position: Vector3;
    /** view direction at start */
    from: Vector3;
    /** rotation from the start direction to the direction of the pivot */
    rotation: Quaternion;
    /** distance from camera to pivot */
    distance: number;
    pivot: Vector3;
}

/** A copy of the vector with nulls replaced. The vector comes from document data, which must stay as read. */
const _replaceNull = function(vector: number[], replacement: number)
{
    return vector.map(value => value === null ? replacement : value);
};

/**
 * Voyager explorer orbit navigation.
 * Controls manipulation and parameters of the camera.
 */
export default class CVOrbitNavigation extends CObject3D
{
    static readonly typeName: string = "CVOrbitNavigation";

    static readonly text: string = "Orbit Navigation";
    static readonly icon: string = "";

    protected static readonly ins = {
        enabled: types.Boolean("Settings.Enabled", true),
        pointerEnabled: types.Boolean("Settings.PointerEnabled", true),
        promptEnabled: types.Boolean("Settings.PromptEnabled", true),
        isInUse: types.Boolean("Camera.IsInUse", false),
        preset: types.Enum("Camera.ViewPreset", EViewPreset, EViewPreset.None),
        projection: types.Enum("Camera.Projection", EProjection, EProjection.Perspective),
        lightsFollowCamera: types.Boolean("Navigation.LightsFollowCam", true),
        autoRotation: types.Boolean("Navigation.AutoRotation", false),
        autoRotationSpeed: types.Number("Navigation.AutoRotationSpeed", 10),
        mode: types.Enum("Navigation.Mode", ENavigationType, ENavigationType.Orbit),
        zoomExtents: types.Event("Settings.ZoomExtents"),
        autoZoom: types.Boolean("Settings.AutoZoom", true),
        orbit: types.Vector3("Current.Orbit", [ -25, -25, 0 ]),
        offset: types.Vector3("Current.Offset", [ 0, 0, 100 ]),
        pivot: types.Vector3("Current.Pivot", [ 0, 0, 0 ]),
        minOrbit: types.Vector3("Limits.Min.Orbit", [ -90, -Infinity, -Infinity ]),
        minOffset: types.Vector3("Limits.Min.Offset", [ -Infinity, -Infinity, 0.1 ]),
        maxOrbit: types.Vector3("Limits.Max.Orbit", [ 90, Infinity, Infinity ]),
        maxOffset: types.Vector3("Limits.Max.Offset", [ Infinity, Infinity, Infinity ]),
        keyNavActive: types.Enum("Navigation.KeyNavActive", EKeyNavMode),
        promptActive: types.Boolean("Navigation.PromptActive", false)
    };

    ins = this.addInputs<CObject3D, typeof CVOrbitNavigation.ins>(CVOrbitNavigation.ins);

    private _controller = new CameraController();
    private _scene: CScene = null;
    private _modelBoundingBox: Box3 = null;
    private _hasChanged = false;
    private _hasZoomed = false;
    private _isAutoZooming = false;
    private _autoRotationStartTime = null;
    private _initYOrbit = null;
    private _lastClick: { time: number, x: number, y: number } = null;
    private _pivotAnimation: IPivotAnimation = null;
    private _pivotMarker = new PivotMarker();

    constructor(node: Node, id: string)
    {
        super(node, id);
        this._scene = this.scene;
        this.object3D = this._pivotMarker;
    }

    get settingProperties() {
        return [
            this.ins.enabled,
            this.ins.mode,
            this.ins.orbit,
            this.ins.offset,
            this.ins.pivot,
            this.ins.autoZoom,
            this.ins.autoRotation,
            this.ins.autoRotationSpeed,
            this.ins.lightsFollowCamera,
            this.ins.minOrbit,
            this.ins.minOffset,
            this.ins.maxOrbit,
            this.ins.maxOffset,
        ];
    }

    get snapshotProperties() {
        return [
            this.ins.orbit,
            this.ins.offset,
            this.ins.pivot,
        ];
    }

    protected get assetManager() {
        return this.getMainComponent(CVAssetManager);
    }
    protected get sceneNode() {
        return this.getSystemComponent(CVScene);
    }
    protected get arManager() {  // HACK - need a centralized place to reference shadowRoot of this instance
        return this.getSystemComponent(CVARManager);
    }

    create()
    {
        super.create();

        this.system.on<IPointerEvent>(["pointer-down", "pointer-up", "pointer-move"], this.onPointer, this);
        this.system.on<ITriggerEvent>("wheel", this.onTrigger, this);
        this.system.on<IKeyboardEvent>("keydown", this.onKeyboard, this);

        this.assetManager.outs.completed.on("value", this.onLoadingCompleted, this);
        this.sceneNode.outs.boundingRadius.on("value", this.onBoundsChange, this);
    }

    dispose()
    {
        this.sceneNode.outs.boundingRadius.off("value", this.onBoundsChange, this);
        this.assetManager.outs.completed.off("value", this.onLoadingCompleted, this);

        this.system.off<IPointerEvent>(["pointer-down", "pointer-up", "pointer-move"], this.onPointer, this);
        this.system.off<ITriggerEvent>("wheel", this.onTrigger, this);
        this.system.off<IKeyboardEvent>("keydown", this.onKeyboard, this);

        this._pivotMarker.dispose();
        super.dispose();
    }

    update()
    {
        const ins = this.ins;
        const controller = this._controller;

        const cameraComponent = this._scene.activeCameraComponent;
        const camera = cameraComponent ? cameraComponent.camera : null;

        const { projection, preset, orbit, offset, pivot } = ins;

        // camera projection
        if (cameraComponent && projection.changed) {
            camera.setProjection(projection.getValidatedValue());
            cameraComponent.ins.projection.setValue(projection.value, true);

            if (!camera.isOrthographicCamera) {
                camera.size = cameraComponent.ins.size.value;
                camera.far = cameraComponent.ins.far.value;
                camera.updateProjectionMatrix();
            }
        }

        // camera preset
        if (preset.changed && preset.value !== EViewPreset.None) {
            orbit.setValue(_orientationPresets[preset.getValidatedValue()].slice());
        }

        // nav mode
        let reanchorPivot = false;
        if (ins.mode.changed) {
            // coming back from Fly or Walk: orbit around what's in front of the camera
            reanchorPivot = controller.controllerMode !== EControllerMode.Orbit
                && ins.mode.value === ENavigationType.Orbit;

            switch(ins.mode.value) {
                case ENavigationType.Orbit:
                    controller.controllerMode = EControllerMode.Orbit;
                    break;
                case ENavigationType.Fly:
                    controller.controllerMode = EControllerMode.Fly;
                    break;
                case ENavigationType.Walk:
                    controller.controllerMode = EControllerMode.Walk;
                    break;
            }
        }

        // include lights
        if (ins.lightsFollowCamera.changed) {
            const lightTransform = this.getLightTransform();
            if (lightTransform) {
                if (ins.lightsFollowCamera.value) {
                    lightTransform.ins.order.setValue(ERotationOrder.ZXY);
                    lightTransform.ins.rotation.reset();
                    lightTransform.ins.rotation.linkFrom(orbit, 1, 1);
                }
                else {
                    lightTransform.ins.rotation.unlinkFrom(orbit, 1, 1);
                    lightTransform.ins.rotation.reset();
                }
            }
        }

        const { minOrbit, minOffset, maxOrbit, maxOffset} = ins;

        // orbit, offset and limits
        if (orbit.changed || offset.changed || pivot.changed) {
            // camera set from outside (tour, annotation view, UI): stop ongoing motion
            this._pivotAnimation = null;
            controller.stop();
            controller.orbit.fromArray(orbit.value);
            controller.offset.fromArray(offset.value);
            controller.pivot.fromArray(pivot.value);
        }

        if (reanchorPivot) {
            this._pivotAnimation = null;
            controller.stop();
            this.reanchorPivot();
        }

        if (minOrbit.changed || minOffset.changed || maxOrbit.changed || maxOffset.changed) {
            controller.minOrbit.fromArray(minOrbit.value);
            controller.minOffset.fromArray(minOffset.value);
            controller.maxOrbit.fromArray(maxOrbit.value);
            controller.maxOffset.fromArray(maxOffset.value);
        }

        // zoom extents
        if (camera && ins.zoomExtents.changed) {
            const scene = this.getGraphComponent(CVScene);
            if(scene.models.some(model => model.outs.updated.changed)) {
                scene.update(null);
            }
            this._modelBoundingBox = scene.outs.boundingBox.value;
            if(this._isAutoZooming && (!this.ins.autoZoom.value || this._modelBoundingBox.isEmpty())) {
                /*edge case when loaded event triggers before document parsing */
            }
            else {
                // Hack until we have a better way to make sure camera is initialized on first zoom
                if(controller.camera) {
                    cameraComponent.camera.aspect = controller.camera.aspect;
                }

                controller.camera = cameraComponent.camera;
            
                this._pivotAnimation = null;
                controller.stop();
                controller.zoomExtents(this._modelBoundingBox);
                //cameraComponent.ins.zoom.set();
                this._hasZoomed = true;
            }
            this._isAutoZooming = false;
        }

        // auto rotate
        if (ins.autoRotation.changed) {
            this._autoRotationStartTime = ins.autoRotation.value ? performance.now() : null;
        }
        if (ins.promptActive.changed && !this._autoRotationStartTime) {
            this._initYOrbit = controller.orbit.y;
            this._autoRotationStartTime = ins.promptActive.value ? performance.now() : null;
        }

        return true;
    }

    tick()
    {
        const ins = this.ins;
        const cameraComponent = this._scene.activeCameraComponent;

        if (!ins.enabled.value || !cameraComponent) {
            return;
        }

        // catch projection mismatch
        if(cameraComponent.ins.projection.value != ins.projection.value) {
            ins.projection.setValue(cameraComponent.ins.projection.value);
        }

        const controller = this._controller;
        controller.camera = cameraComponent.camera;

        const transform = cameraComponent.transform;
        const isAnimating = this.updatePivotAnimation();
        const forceUpdate = this.changed || isAnimating || ins.autoRotation.value || ins.promptActive.value;

        if ((ins.autoRotation.value || ins.promptActive.value) && this._autoRotationStartTime) {
            const now = performance.now();
            const delta = (now - this._autoRotationStartTime) * 0.001;
            if(ins.autoRotation.value) {
                // auto-rotation function
                controller.orbit.y += ins.autoRotationSpeed.value * delta;
                this._autoRotationStartTime = now;
            }
            else {
                const prompt = this.arManager.shadowRoot.getElementById("prompt") as HTMLElement;

                if(prompt) {
                    // prompt rotation function
                    const pause = 2.0;
                    const period = 1.5;
                    const cycle = 2.0 * period;
                    const fadeLength = 0.2 * period;
                    let deltaMod = delta % (cycle + pause);
                    if(deltaMod > cycle && deltaMod < cycle + pause) {
                        prompt.style.opacity = deltaMod < cycle + fadeLength ? `${1.0 - ((deltaMod - cycle) / fadeLength)}` : "0.0";
                        deltaMod = 0.0;
                    }
                    else if(deltaMod < fadeLength) {
                        prompt.style.opacity = deltaMod < fadeLength ? `${deltaMod / fadeLength}` : "1.0";
                    }
                    
                    const promptOffset = Math.sin((deltaMod/period) * Math.PI) * 20.0;
                    controller.orbit.y = this._initYOrbit + promptOffset;
            
                    prompt.style.transform = `translateX(${-4*promptOffset}px)`;
                }
            }
        }

        // in Orbit mode, only panning moves the pivot while updating the camera
        _vec3.copy(controller.pivot);
        if (controller.updateCamera(transform.object3D, forceUpdate)) {
            if (controller.controllerMode === EControllerMode.Orbit && !_vec3.equals(controller.pivot)) {
                this._pivotMarker.track(controller.pivot);
            }

            controller.orbit.toArray(ins.orbit.value);
            ins.orbit.set(true);
            controller.offset.toArray(ins.offset.value);
            ins.offset.set(true);
            controller.pivot.toArray(ins.pivot.value);
            ins.pivot.set(true);

            // if camera has moved, set preset to "None"
            if (ins.preset.value !== EViewPreset.None && !ins.preset.changed) {
                ins.preset.setValue(EViewPreset.None, true);
            }
            
            if(!ins.isInUse.value && this._hasChanged) {
                ins.isInUse.setValue(true);
            }

            if (transform) {
                transform.setPropertiesFromMatrix();
            }
            else {
                cameraComponent.setPropertiesFromMatrix();
            }

            return true;
        }

        // keep rendering until the pivot marker is gone
        return this._pivotMarker.active;
    }

    preRender(context: IRenderContext)
    {
        if (this._modelBoundingBox) {
            context.viewport.zoomExtents(this._modelBoundingBox);
        }
        if (this._pivotMarker.active) {
            this._pivotMarker.update(context.camera, context.viewport.height);
        }
    }

    setChanged(changed: boolean)
    {
        this._hasChanged = changed;
    }

    tock()
    {
        this._modelBoundingBox = null;
        return false;
    }

    fromData(data: INavigation)
    {
        data = data || {} as INavigation;

        const ins = this.ins;
        const orbit = data.orbit ?? {} as INavigation["orbit"];

        ins.copyValues({
            enabled: data.enabled ?? ins.enabled.schema.preset,
            autoZoom: data.autoZoom ?? ins.autoZoom.schema.preset,
            autoRotation: !!data.autoRotation,
            autoRotationSpeed: data.autoRotationSpeed !== undefined ? data.autoRotationSpeed : ins.autoRotationSpeed.schema.preset,
            lightsFollowCamera: data.lightsFollowCamera ?? ins.lightsFollowCamera.schema.preset,
            mode: ENavigationType[data.type] ?? ins.mode.schema.preset,
            orbit: orbit.orbit ?? ins.orbit.schema.preset,
            offset: orbit.offset ?? ins.offset.schema.preset,
            pivot: orbit.pivot ?? ins.pivot.schema.preset,
            minOrbit: orbit.minOrbit ? _replaceNull(orbit.minOrbit, -Infinity) : ins.minOrbit.schema.preset,
            maxOrbit: orbit.maxOrbit ? _replaceNull(orbit.maxOrbit, Infinity) : ins.maxOrbit.schema.preset,
            minOffset: orbit.minOffset ? _replaceNull(orbit.minOffset, -Infinity) : ins.minOffset.schema.preset,
            maxOffset: orbit.maxOffset ? _replaceNull(orbit.maxOffset, Infinity) : ins.maxOffset.schema.preset,
        });

        if (this.ins.autoZoom.value) {
            this.ins.zoomExtents.set();
            this._isAutoZooming = true;
        }
    }

    toData(): INavigation
    {
        const ins = this.ins;
        const data: Partial<INavigation> = {};

        data.enabled = ins.enabled.value;
        data.autoZoom = ins.autoZoom.value;
        data.autoRotation = ins.autoRotation.value;
        data.autoRotationSpeed = ins.autoRotationSpeed.value;
        data.lightsFollowCamera = ins.lightsFollowCamera.value;

        data.type = ENavigationType[ins.mode.value] as TNavigationType;

        data.orbit = {
            orbit: ins.orbit.cloneValue(),
            offset: ins.offset.cloneValue(),
            pivot: ins.pivot.cloneValue(),
            minOrbit: ins.minOrbit.cloneValue(),
            maxOrbit: ins.maxOrbit.cloneValue(),
            minOffset: ins.minOffset.cloneValue(),
            maxOffset: ins.maxOffset.cloneValue(),
        };

        return data as INavigation;
    }

    protected getLightTransform()
    {
        const lights = this.graph.findNodeByName("Lights");
        return lights && lights.getComponent(CTransform, true);
    }

    protected onPointer(event: IPointerEvent)
    {
        const viewport = event.viewport;

        // if viewport has it's own camera, don't handle event here
        if (viewport.camera) {
            return;
        }

        if (this.ins.enabled.value && this._scene.activeCameraComponent) {
            if (event.type === "pointer-down" && window.getSelection().type !== "None") {
                window.getSelection().removeAllRanges();
            }
            if (this.isDoubleClick(event)) {
                this.onDoubleClick(event);
            }
            else if (event.type === "pointer-move" && event.isDragging) {
                this.finishPivotAnimation();
            }
            this._controller.setViewportSize(viewport.width, viewport.height);
            this._controller.onPointer(event);
            event.stopPropagation = true;
        }

        this._hasChanged = true;
    }

    /**
     * Detects double clicks and double taps from pointer events.
     * Native dblclick events are not emitted for touch input.
     */
    protected isDoubleClick(event: IPointerEvent): boolean
    {
        if (event.type === "pointer-up" && event.isDragging) {
            this._lastClick = null;
        }
        if (event.type !== "pointer-down") {
            return false;
        }

        // single pointer only (not a pinch), left button for mice
        if (!event.isPrimary || event.pointerCount !== 1
                || (event.source === "mouse" && event.originalEvent.button !== 0)) {
            this._lastClick = null;
            return false;
        }

        const last = this._lastClick;
        const time = event.originalEvent.timeStamp;
        const isDouble = !!last && time - last.time < 400
            && Math.abs(event.localX - last.x) + Math.abs(event.localY - last.y) < 10;

        this._lastClick = isDouble ? null : { time, x: event.localX, y: event.localY };
        return isDouble;
    }

    /**
     * Places the pivot on the camera's view axis, at the depth of the scene's center.
     * Camera stays in place.
     */
    protected reanchorPivot()
    {
        const controller = this._controller;
        const box = this.getGraphComponent(CVScene).outs.boundingBox.value;

        let distance = box.isEmpty() ? 0 : controller.getViewDepth(box.getCenter(_vec3));
        if (!(distance > 0)) {
            // scene is behind the camera
            distance = controller.boundsRadius || controller.offset.length();
        }

        controller.setPivotDistance(distance);
    }

    protected onDoubleClick(event: IPointerEvent)
    {
        if (!(event.component instanceof CVModel2)) {
            return;
        }

        const model = event.component;
        const meshTransform = getMeshTransform(model.object3D, event.object3D);
        const bounds = model.localBoundingBox.clone().applyMatrix4(meshTransform);

        // picked position is in mesh space, bring it back to world space
        const position = event.view.pickPosition(event, bounds)
            .applyMatrix4(meshTransform.invert())
            .applyMatrix4(model.object3D.matrix)
            .applyMatrix4(model.transform.object3D.matrixWorld);

        this.animatePivot(position);
        this._pivotMarker.start(position);
    }

    /**
     * Moves the pivot to the given position and smoothly turns the camera, in place, to face it.
     */
    protected animatePivot(pivot: Vector3)
    {
        const controller = this._controller;
        const position = controller.getCameraPosition(new Vector3());
        const to = pivot.clone().sub(position);
        const distance = to.length();
        if (distance === 0) {
            return;
        }
        to.divideScalar(distance);

        const from = controller.getViewDirection(new Vector3());
        const angle = from.angleTo(to) * math.RAD2DEG;

        this._pivotAnimation = {
            start: performance.now(),
            duration: math.limit(angle / 90, 0.2, 0.6) * 1000,
            position,
            from,
            rotation: new Quaternion().setFromUnitVectors(from, to),
            distance,
            pivot: pivot.clone(),
        };
    }

    /**
     * Advances the pivot animation, if any.
     * @returns true if the controller has been updated.
     */
    protected updatePivotAnimation(): boolean
    {
        const animation = this._pivotAnimation;
        if (!animation) {
            return false;
        }

        const t = (performance.now() - animation.start) / animation.duration;
        if (t >= 1) {
            this.finishPivotAnimation();
            return true;
        }

        // look at a point turning from the current view direction to the pivot
        _quat.slerpQuaternions(_quatIdentity, animation.rotation, easingFunctions.EaseOutQuad(t));
        _vec3.copy(animation.from).applyQuaternion(_quat)
            .multiplyScalar(animation.distance)
            .add(animation.position);
        this._controller.setPivot(_vec3);
        return true;
    }

    /**
     * Jumps to the end of the pivot animation, if any.
     */
    protected finishPivotAnimation()
    {
        const animation = this._pivotAnimation;
        if (animation) {
            this._pivotAnimation = null;
            this._controller.setPivot(animation.pivot);
        }
    }

    protected onTrigger(event: ITriggerEvent)
    {
        const viewport = event.viewport;

        // if viewport has it's own camera, don't handle event here
        if (viewport.camera) {
            return;
        }

        if (this.ins.enabled.value && this._scene.activeCameraComponent) {
            this.finishPivotAnimation();
            this._controller.setViewportSize(viewport.width, viewport.height);
            this._controller.onTrigger(event);
            event.stopPropagation = true;
        }

        this._hasChanged = true;
    }

    protected onKeyboard(event: IKeyboardEvent)
    {
        const viewport = event.viewport;

        // if viewport has it's own camera, don't handle event here
        if (viewport.camera) {
            return;
        }

        if (this.ins.enabled.value && this._scene.activeCameraComponent) {
            if(event.key.includes("Arrow")) {
                if(event.ctrlKey) {
                    this.ins.keyNavActive.setValue(EKeyNavMode.Zoom);
                }
                else if(event.shiftKey) {
                    this.ins.keyNavActive.setValue(EKeyNavMode.Pan);
                }
                else {
                    this.ins.keyNavActive.setValue(EKeyNavMode.Orbit);
                }
            }
            if(event.key.includes("Arrow")) {
                this.finishPivotAnimation();
            }
            this._controller.setViewportSize(viewport.width, viewport.height);
            if(this._controller.onKeypress(event)) {
                event.originalEvent.preventDefault();
            }
            event.stopPropagation = true;
        }

        this._hasChanged = true;
    }

    protected onLoadingCompleted(isLoading: boolean)
    {
        if (this.ins.autoZoom.value && (!this._hasChanged || !this._hasZoomed)) {
            this.ins.zoomExtents.set();
            this._isAutoZooming = true;
        }
    }

    protected onBoundsChange()
    {
        this._controller.boundsRadius = this.sceneNode.outs.boundingRadius.value;
    }
}
