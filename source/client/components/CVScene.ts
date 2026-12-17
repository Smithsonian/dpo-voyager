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

import { Vector3, Box3, Plane, Object3D, PerspectiveCamera, OrthographicCamera, Spherical, LightShadow } from "three";

import { IComponentEvent, types } from "@ff/graph/Component";

import Property from "@ff/graph/Property";

import { EUnitType, TUnitType } from "client/schema/common";
import { IDocument, IScene } from "client/schema/document";

import CVNode from "./CVNode";
import CVModel2 from "./CVModel2";
import unitScaleFactor from "client/utils/unitScaleFactor";
import CTransform from "client/../../libs/ff-scene/source/components/CTransform";
import CVCamera from "./CVCamera";
import CVSetup from "./CVSetup";
import CRenderer from "client/../../libs/ff-scene/source/components/CRenderer";
import { CLight, ICVLight } from "./lights/CVLight";
import CDirectionalLight from "@ff/scene/components/CDirectionalLight";
import CAmbientLight from "@ff/scene/components/CAmbientLight";
import CHemisphereLight from "@ff/scene/components/CHemisphereLight";
import CSunLight from "@ff/scene/components/CSunLight";

////////////////////////////////////////////////////////////////////////////////

const _vec3 = new Vector3();
const _vec3b = new Vector3();
const _box = new Box3();

function light_has_shadowSize(l : CLight): l is (CLight & {ins: {shadowSize: Property<number>}}) {
    return "shadowSize" in l.ins;
}

function light_has_distance(l :CLight): l is (CLight & {ins: {distance: Property<number>}}){
    return "distance" in l.ins;
}

/**
 * Manages the scene and the nodes in the scene tree.
 *
 *  * ### Events
 * - *"bounding-box*" - emitted after the scene's model bounding box changed.
 */
export default class CVScene extends CVNode
{
    static readonly typeName: string = "CVScene";

    static readonly text: string = "Scene";
    static readonly icon: string = "hierarchy";

    protected static readonly ins = {
        units: types.Enum("Scene.Units", EUnitType, EUnitType.cm),
        modelUpdated: types.Event("Scene.ModelUpdated"),
        modelTransformUpdated: types.Event("Scene.ModelUpdated"),
        lightUpdated: types.Event("Scene.LightUpdated"),
        sceneTransformed: types.Event("Scene.Transformed"),
    };

    protected static readonly outs = {
        units: types.Enum("Scene.Units", EUnitType, EUnitType.cm),
        boundingBox: types.Object("Models.BoundingBox", Box3),
        boundingRadius: types.Number("Models.BoundingRadius"),
    };

    ins = this.addInputs<CVNode, typeof CVScene.ins>(CVScene.ins);
    outs = this.addOutputs<CVNode, typeof CVScene.outs>(CVScene.outs);


    get settingProperties() {
        return null;
    }

    get snapshotProperties() {
        return null;
    }

    get models() {
        return this.getGraphComponents(CVModel2);
    }

    get cameras() {
        return this.getGraphComponents(CVCamera);
    }

    get setup() {
        return this.getGraphComponent(CVSetup);
    }

    protected get renderer() {
        return this.getMainComponent(CRenderer);
    }

    create()
    {
        super.create();

        this.outs.boundingBox.setValue(new Box3());

        this.graph.components.on(CVModel2, this.onModelComponent, this);

        this.models.forEach(model => {
            model.ins.globalUnits.linkFrom(this.ins.units);
            this.ins.modelUpdated.linkFrom(model.outs.updated);
            model.transform.ins.rotation.on("value", this.onModelTransformUpdate, this);
        });
    }

    update(context)
    {
        const ins = this.ins;
        const outs = this.outs;

        if (ins.units.changed) {
            this.updateTransformHierarchy();
        }
        if (ins.units.changed || ins.modelUpdated.changed || ins.modelTransformUpdated.changed || ins.sceneTransformed.changed) {
            this.updateModelBoundingBox();
        }
        if (ins.units.changed || ins.modelUpdated.changed) {                   
            this.updateLights();
            this.updateCameras();
        }
        if (ins.units.changed) {
            outs.units.setValue(ins.units.value);
        }
        if (ins.lightUpdated.changed) {
            this.updateLights();
        }

        return true;
    }

    dispose()
    {
        this.graph.components.off(CVModel2, this.onModelComponent, this);
        this.models.forEach(model => {
            model.transform.outs.matrix.off('value', this.onModelTransformUpdate, this);
        });
        super.dispose();
    }

    fromDocument(document: IDocument, scene: IScene)
    {
        this.ins.units.setValue(EUnitType[scene.units] ?? this.ins.units.schema.preset);
        this.outs.units.setValue(EUnitType[scene.units] ?? this.outs.units.schema.preset);
    }

    toDocument(document: IDocument, scene: IScene)
    {
        scene.units = EUnitType[this.ins.units.getValidatedValue()] as TUnitType;
    }
    
    restoreSavedState(){
        this.models.forEach(model => {
            if(model.hasRestoreState) {
                (model.transform as CVNode).setFromSavedData();
                model.fromSavedDocumentState(true);
            }
        });

        const lightNode = this.graph.findNodeByName("Lights");
        const lightsTransform = lightNode.getComponent(CVNode, true);

        lightsTransform?.setFromSavedData();
        const lightTransforms = lightsTransform?.children as Array<CVNode>;
        lightTransforms.forEach(lightTransform => {
            lightTransform.setFromSavedData();
            const lights = lightTransform.getComponents(CLight) as Array<ICVLight>;
            lights.forEach(l => l.setFromSavedData())
        });
        this.cameras.forEach(camera => {
            camera.setFromSavedData();
        });
       
    }

    protected onModelComponent(event: IComponentEvent<CVModel2>)
    {
        const model = event.object;

        if (event.add) {
            model.ins.globalUnits.linkFrom(this.ins.units);
            this.ins.modelUpdated.linkFrom(model.outs.updated);
            model.transform.outs.matrix.on('value', this.onModelTransformUpdate, this);
        }

        //this.updateModelBoundingBox();
    }

    protected updateModelBoundingBox()
    {
        if (ENV_DEVELOPMENT) {
            //console.log("CVScene.updateModelBoundingBox");
        }

        const box = this.outs.boundingBox.value;
        box.makeEmpty();

        // the models' bounding boxes, in world space
        this.models.forEach(model => {
            if(!model.object3D.visible) {
                return;
            }
            // catches geometry moved by animations
            model.composeLocalBoundingBox();
            const localBox = model.localBoundingBox;
            // no bounds yet, or a model without geometry
            if(localBox.isEmpty() || localBox.min.equals(localBox.max)) {
                return;
            }
            model.object3D.matrixWorldNeedsUpdate = true;
            model.object3D.updateWorldMatrix(true, false);
            box.union(_box.copy(localBox).applyMatrix4(model.object3D.matrixWorld));
        });
        box.getSize(_vec3);

        if(_vec3.length() > 0) {
            this.outs.boundingBox.set();
            this.outs.boundingRadius.setValue(_vec3.length() * 0.5);
        }
        else {
            this.outs.boundingRadius.setValue(10.0);
        }
    }

    protected updateTransformHierarchy()
    {
        if(this.models.length === 0) {
            return;
        }

        const {ins, outs} = this;
        const unitScale = unitScaleFactor(outs.units.value, ins.units.value);
        const object3D = this.models[0].object3D.parent.parent;  // TODO: Should probably crawl all the way up the hierarchy

        object3D.position.multiplyScalar(unitScale);
        object3D.updateMatrix();
        object3D.updateMatrixWorld(true);

        this.models.forEach(model => {
            const modelParent = model.object3D.parent;

            modelParent.position.multiplyScalar(unitScale);
            modelParent.updateMatrix();
            modelParent.updateMatrixWorld(true);
        });
    }

    protected updateLights()
    {
        const {ins, outs} = this; 
        const lightNode = this.graph.findNodeByName("Lights");

        if(lightNode) {
            const lightTransform = lightNode.getComponent(CTransform, true);       
            const unitScale = unitScaleFactor(outs.units.value, ins.units.value);

            lightTransform.ins.scale.setValue([1.0,1.0,1.0]);  // Hack to avoid dealing with group scaling
            
            // Scale position by unit factor
            lightTransform.children.forEach(light => {
                const lights = light.getComponents(CLight) as Array<CLight>;
                for(let lightNode of lights){
                    if(lightNode instanceof CDirectionalLight || lightNode instanceof CSunLight){

                        if(lightNode instanceof CDirectionalLight){
                            _vec3.copy(lightNode.light.position);
                        }
                        else{
                            _vec3.copy(lightNode.light.parent.position);
                        }
                        _vec3b.copy(lightNode.light.target.position);
                        const dir = _vec3b.sub(_vec3).normalize();
                        dir.applyEuler(lightNode.transform.object3D.rotation);

                        // standardize directional lights to always point at the origin
                        _vec3.copy(dir.negate().multiplyScalar(this.outs.boundingRadius.value*1.2));

                        // account for any scene unit changes
                        _vec3.multiplyScalar(unitScale);
                        lightNode.transform.ins.position.setValue(_vec3.toArray());
                        _vec3.setScalar(this.outs.boundingRadius.value*unitScale*0.2);
                        lightNode.transform.ins.scale.setValue(_vec3.toArray());
                        lightNode.light.updateMatrix();
                    }else{
                        _vec3.fromArray(lightNode.transform.ins.position.value);
                        _vec3.multiplyScalar(unitScale);
                        lightNode.transform.ins.position.setValue(_vec3.toArray());

                        // set appropriate light scaling
                        if(lightNode instanceof CAmbientLight || lightNode instanceof CHemisphereLight) {
                            _vec3.setScalar(this.outs.boundingRadius.value*unitScale*0.2); 
                        }
                        else {
                            _vec3.fromArray(lightNode.transform.ins.scale.value);
                            _vec3.multiplyScalar(unitScale);
                        }
                        lightNode.transform.ins.scale.setValue(_vec3.toArray());
                        lightNode.light?.updateMatrix();
                    }

                    if(light_has_shadowSize(lightNode)){
                        lightNode.ins.shadowSize.setValue(this.outs.boundingRadius.value*2.0);
                    }else if(light_has_distance(lightNode)){
                        if(lightNode.ins.distance.value ){
                            lightNode.ins.distance.setValue(lightNode.ins.distance.value * unitScale);
                        }else if("shadow" in lightNode.light){
                            if("far" in (lightNode.light.shadow as LightShadow)?.camera ){
                                //When distance is not set, shadow's far plane isn't updated on rescale
                                ((lightNode.light.shadow as LightShadow).camera as PerspectiveCamera|OrthographicCamera).far = ((lightNode.light.shadow as LightShadow).camera as PerspectiveCamera|OrthographicCamera).far * unitScale;
                            }
                        }
                    }
    
                }

            });
        }
    }

    protected updateCameras()
    {
        if(this.renderer.views[0] && this.renderer.views[0].renderer.xr.isPresenting) {
            return;
        }

        this.updateCameraHelper();
    }

    protected updateCameraHelper = () =>
    {
        const navOffset = this.setup.navigation.ins.offset.value;
        const orbitRadius =  _vec3.set(navOffset[0], navOffset[1], navOffset[2]).length();

        if(!this.system.getComponent("CVStoryApplication", true)) {
            const maxOffset = 2.5 * Math.max(orbitRadius, this.outs.boundingRadius.value);
            const currOffset = this.setup.navigation.ins.maxOffset.value;
            //const zOffset = navOffset[2] < currOffset[2] ? Math.min(currOffset[2], maxOffset) : maxOffset;
            this.setup.navigation.ins.maxOffset.setValue([currOffset[0], currOffset[1], maxOffset]);
        }

        this.cameras.forEach(camera => {
            if(camera.addIns.autoNearFar.value) {
                const far = 4 * Math.max(orbitRadius, this.outs.boundingRadius.value);
                const near = Math.min(far / 1000.0, this.outs.boundingRadius.value / 100.0);
                if(far < camera.ins.far.value || camera.ins.far.value < 2*this.setup.navigation.ins.maxOffset.value[2]) {
                    camera.ins.far.setValue(far);
                    camera.ins.near.setValue(near);
                    this.setup.navigation.ins.projection.set(); // trigger projection update
                }
            }
        });
    }

    protected onModelTransformUpdate(){
        this.ins.modelTransformUpdated.set();
    }

}