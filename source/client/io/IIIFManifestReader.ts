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

import { Manifest, Scene, TranslateTransform, RotateTransform, ScaleTransform, SpecificResource, parseManifest, loadManifest, AnnotationPage, Annotation, Canvas } from "@iiif/3d-manifesto-dev";

import math from "@ff/three/math";
import CVModel2 from "client/components/CVModel2";
import CTransform from "@ff/scene/components/CTransform";
import NVNode from "client/nodes/NVNode";
import CVPointLight from "client/components/lights/CVPointLight";
import CVDirectionalLight from "client/components/lights/CVDirectionalLight";
import CVSpotLight from "client/components/lights/CVSpotLight";
import CLight from "@ff/scene/components/CLight";
import { EProjection } from "@ff/three/UniversalCamera";
import CVEnvironmentLight from "client/components/lights/CVEnvironmentLight";
import CVAmbientLight from "client/components/lights/CVAmbientLight";
import { EEasingCurve } from "@ff/core/easing";
import sanitizeHtml from 'sanitize-html';
import { Matrix4, Vector3, Euler, Mesh, MeshStandardMaterial, BufferGeometry, BufferAttribute, DoubleSide, Color } from "three";
import ExplorerApplication from "client/applications/ExplorerApplication";
import CVDocumentProvider from "client/components/CVDocumentProvider";
import CVScene from "client/components/CVScene";
import VAnnotation from "client/models/Annotation";
import { DEFAULT_LANGUAGE, ELanguageType, EUnitType } from "client/schema/common";
import CVAnnotationView from "client/components/CVAnnotationView";
import CVAssetReader from "client/components/CVAssetReader";
import Document from "@ff/core/Document";
import CVSetup from "client/components/CVSetup";
import { Dictionary } from "@ff/core/types";
import { IDeltaState } from "@ff/graph/components/CTweenMachine";
import uniqueId from "@ff/core/uniqueId";
import { EActionPlayStyle, EActionTrigger, EActionType, IAction, TActionPlayStyle, TActionTrigger, TActionType } from "client/schema/meta";
import CVMeta from "client/components/CVMeta";

////////////////////////////////////////////////////////////////////////////////

const _mat4a = new Matrix4();
const _mat4b = new Matrix4();
const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _euler = new Euler();
const _color = new Color();
const _upVector = new Vector3(0,1,0);

const lightTypes = [
    "ambientlight",
    "directionallight",
    "pointlight",
    "spotlight",
    "imagebasedlight"
] as const;

export default class IIIFManifestReader {
    application: ExplorerApplication = null;

    constructor(application: ExplorerApplication) {
      this.application = application;
    }

    // load IIIF manifest
    loadIIIFManifest(data: any)
    {
        const app = this.application;
        const models: CVModel2[] = [];
        const annotations: Dictionary<VAnnotation> = {};
        const lightList: Dictionary<CLight> = {};
        const modelList: Dictionary<CVModel2> = {};
        const actionList: Dictionary<IAction> = {};
        console.log("LOADING IIIF MANIFEST");
        const docProvider = app.system.getMainComponent(CVDocumentProvider);
        const assetReader = app.system.getMainComponent(CVAssetReader);
        const activeDoc = docProvider.activeComponent;
        const iiifManifest = new IIIFManifest(data);
        let manifestJson = null;

        const cvScene = activeDoc.getInnerComponent(CVScene);
        const setup = activeDoc.setup;

        iiifManifest.loadManifest().then(() => {
        const scenes = iiifManifest.scenes;

        // import and set titles
        activeDoc.meta.collection.dictionary["titles"] = {};
        const titles = activeDoc.meta.collection.get("titles");
        iiifManifest.manifest.getLabel().forEach(label => {
            titles[label.locale.substring(0,2).toUpperCase()] = label._value;
        });
        activeDoc.ins.title.setValue(titles[ELanguageType[setup.language.outs.activeLanguage.value]]);

        // add summary metadata
        activeDoc.meta.collection.insert(iiifManifest.manifest.getSummary().getValue(), "IIIFManifestSummary");

        scenes.forEach(scene => {
            const iiifModels = [];
            const iiifCameras = [];
            const iiifLights = [];
            const iiifComments = [];
            const iiifCanvases = [];
            const iiifAudio = [];
            const iiifActivations = [];
            const iiifSupplementing = [];
            let narrativeCaption = null;

            const nodeMap: Dictionary<string> = {};

            // Set scene name
            cvScene.node.name = scene.getLabel().getValue() ?? "Scene";

            // Set scene units
            const sceneScale = scene.getProperty("spatialScale")?.quantityValue as number;  // TODO: add accessor to Manifesto
            if(sceneScale) {
                const unitMap = [{factor: 0.001, unit: EUnitType.mm}, {factor: 0.01, unit: EUnitType.cm}, 
                    {factor: 1, unit: EUnitType.m}, {factor: 1000, unit: EUnitType.km}, {factor: 0.0254, unit: EUnitType.in},
                    {factor: 0.3048, unit: EUnitType.ft}, {factor: 0.9144, unit: EUnitType.yd}, {factor: 1.609e+3, unit: EUnitType.mi}];
     
                const factor = unitMap.find(obj => Math.abs(obj.factor-sceneScale) < 0.001)?.unit;
                cvScene.ins.units.setValue(factor || EUnitType.m);
            }
            else {
                cvScene.ins.units.setValue(EUnitType.m);
                cvScene.outs.units.setValue(EUnitType.m);
            }

            const bgColor = scene.getBackgroundColor() as any;      
            if(bgColor) {
                app.setBackgroundStyle("solid");
                app.setBackgroundColor("rgb("+bgColor.red+","+bgColor.green+","+bgColor.blue+")");
            }

            const annos = iiifManifest.annotationsFromScene(scene);
console.log(annos);
            annos.forEach((anno) => {

                if(anno.getProperty("motivation").includes("commenting")) {
                    iiifComments.push(anno);
                    return;
                }
                if(anno.getProperty("motivation").includes("supplementing")) {
                    iiifSupplementing.push(anno);
                    return;
                }

                const obj = anno.getBody()[0];
                const body = obj.isSpecificResource() ? obj.getSource() : obj;
                
                const type = (body as any).getType();console.log(type);
                switch(type) {
                    case "model":
                        iiifModels.push(anno);
                        break;
                    case "perspectivecamera":
                    case "orthographiccamera":
                        iiifCameras.push(anno);
                        break;
                    case "directionallight":
                    case "spotlight":
                    case "pointlight":
                    case "ambientlight":
                    case "imagebasedlight":
                        iiifLights.push(anno);
                        break;
                    case "canvas":
                        iiifCanvases.push(anno);
                        break;
                    case "sound":
                    case "audio":
                        iiifAudio.push(anno);
                        break;
                    case "text":
                        if((body as any).isSoundCaption) {
                            narrativeCaption = anno;
                        }
                        break;
                    case "annotation":
                        if(anno.getProperty("motivation").includes("activating")) {
                            iiifActivations.push(anno);
                        }
                        break;
                    default:
                        console.log("Unsupported IIIF annotation type: "+type);
                }
            });

            // handle models
            iiifModels.forEach((annotation) => {
                const model = annotation.getBody()[0];
                
                const newModel = activeDoc.appendModel(model.isSpecificResource() ? model.getSource()?.id : model.id);
                models.push(newModel);
                newModel.ins.localUnits.setValue(sceneScale ? cvScene.ins.units.value : EUnitType.m);

                const modelLabel = model.getLabelFromSelfOrSource().getValue();
                newModel.node.name = modelLabel ?? "Model";
                newModel.ins.name.setValue(newModel.node.name);

                newModel.setFromMatrix(this.getIIIFBodyTransform(model,annotation));
                
                modelList[annotation.id] = newModel;
            });

            // handle lights
            if(iiifLights.length > 0) {
                setup.navigation.ins.lightsFollowCamera.setValue(false);
                // clear default lights
                const lights = activeDoc.innerGraph.findNodeByName("Lights");
                const defaultLights = lights.getComponent(CTransform).children.slice();
                while(defaultLights.length > 0) {
                    const light = defaultLights.pop();
                    light.hasComponent(CVEnvironmentLight) && !iiifLights.some((light) => light.getBody()[0].isImageBasedLight()) ? 
                        light.getComponent(CVEnvironmentLight).ins.enabled.setValue(false) : light.dispose();
                }
                
                iiifLights.forEach((light) => {
                    const lightBody = light.getBody()[0];
                    const lightLabel = lightBody.getLabelFromSelfOrSource().getValue();
                    let newLight = null;
                    const lightNode = activeDoc.innerGraph.createCustomNode(NVNode);
                    lights.getComponent(CTransform).addChild(lightNode.transform);
                    
                    if(lightBody.isPointLight()) {  
                        newLight = lightNode.createComponent(CVPointLight);
                    }
                    else if(lightBody.isDirectionalLight()) {
                        newLight = lightNode.createComponent(CVDirectionalLight);
                    }
                    else if(lightBody.isSpotLight()) {
                        newLight = lightNode.createComponent(CVSpotLight);
                        (newLight as CVSpotLight).ins.angle.setValue(lightBody.getAngle() || math.PI/3.0);
                    }
                    else if(lightBody.isAmbientLight()) {
                        newLight = lightNode.createComponent(CVAmbientLight);
                    }
                    else if(lightBody.isImageBasedLight()) {
                        newLight = lightNode.createComponent(CVEnvironmentLight);
                    }

                    if(newLight) {
                        // Set properties
                        lightNode.name = lightLabel ?? newLight.typeName;
                        (newLight as CLight).ins.name.setValue(lightNode.name);
                        (newLight as CLight).ins.intensity.setValue(lightBody.getIntensity());

                        if(!lightBody.isImageBasedLight()) {
                            const lightColor = lightBody.getColor().value;
                            (newLight as CLight).ins.color.setValue([lightColor[0]/255,lightColor[1]/255,lightColor[2]/255]);

                            // Handle transform
                            const transform = this.getIIIFBodyTransform(lightBody, light);
                            _vec3a.setFromMatrixPosition(transform);
                            newLight.transform.object3D.matrix.copy(transform);
                            const lookAtTransform = this.getIIIFLookAtTransform(lightBody, scene, _vec3a, _upVector);
                            if(lookAtTransform) {        
                                newLight.transform.object3D.matrix.multiply(lookAtTransform);
                            
                                // lookAt orients z-axis, so need to compensate for lights
                                newLight.transform.object3D.matrix.multiply(_mat4a.makeRotationX(90*math.DEG2RAD));
                            }
                            newLight.transform.setPropertiesFromMatrix();
                        }
                        else {
                            // TODO - handle profile/format appropriately
                            //const profile = lightBody.getProfile();
                            //const format = lightBody.getEnvMapFormat();
                        }

                        if(light.getProperty("behavior")?.includes("hidden")) {
                            newLight.ins.enabled.setValue(false);
                        }
                    }
                    else {
                        console.warn("Unhandled IIIF light type: "+lightBody.getType());
                    }

                    lightList[light.id] = newLight;
                });
            }

            // only handle one camera for now
            if(iiifCameras.length > 0) {
                let hasCamera = false;

                iiifCameras.forEach((camera) => {
                    const behavior = camera.getBehavior();
                    if(!hasCamera && !behavior?.includes("hidden")) {
                        const vCamera = cvScene.cameras[0];
                        const orbitNavIns = setup.navigation.ins;
                        orbitNavIns.autoZoom.setValue(false);
                        orbitNavIns.minOffset.setValue([-Infinity,-Infinity,-Infinity]);

                        const cameraBody = camera.getBody()[0];

                        // set name
                        const cameraLabel = cameraBody.getLabelFromSelfOrSource().getValue();
                        vCamera.node.name = cameraLabel ?? "Camera";

                        _mat4b.copy(this.getIIIFBodyTransform(cameraBody, camera));

                        _vec3a.setFromMatrixPosition(_mat4b);
                        const transform = this.getIIIFLookAtTransform(cameraBody, scene, _vec3a, _upVector);

                        _euler.setFromRotationMatrix(transform ? transform : _mat4b, "YXZ");
                        _vec3b.setFromEuler(_euler).multiplyScalar(math.RAD2DEG);
                        _vec3a.applyMatrix4(_mat4b.makeRotationFromEuler(_euler).invert());

                        orbitNavIns.offset.setValue(_vec3a.toArray());
                        orbitNavIns.orbit.setValue(_vec3b.toArray());

                        // set properties if defined
                        const fov = cameraBody.FieldOfView;
                        if(fov) {
                            vCamera.ins.fov.setValue(fov);
                        }
                        const near = cameraBody.Near;
                        const far = cameraBody.Far;
                        if(near || far) {
                            vCamera.addIns.autoNearFar.setValue(false);
                            near ? vCamera.ins.near.setValue(near) : null;
                            far ? vCamera.ins.far.setValue(far) : null;
                        }
                        vCamera.ins.projection.setValue(cameraBody.isPerspectiveCamera() ? 
                            EProjection.Perspective : EProjection.Orthographic);

                        hasCamera = true;
                    }
                });
            }

            // only handle one scene-level audio element
            if(iiifAudio.length > 0) {
                iiifAudio.forEach((audio) => {
                    const audioBody = audio.getBody();
                    audioBody.forEach(option => {
                        const langCode: string = option.getProperty("language")?.at(0).toUpperCase() || DEFAULT_LANGUAGE;
                        const audioLabel = option.getLabelFromSelfOrSource().getValue();

                        const clipId = Document.generateId();
                        const clip = {
                            id: clipId,
                            name: audioLabel ?? "Audio Element",
                            uris: {},
                            captionUris: {},
                            durations: {}
                        };
                        setup.audio.addAudioClip(clip);
                        const uri: string = option.getProperty("id");
                        clip.uris[langCode] = uri;
                        setup.audio.updateAudioClip(clipId);

                        nodeMap[audio.id] = clipId;

                        // TODO load caption
                    });

                    // TODO: Handle narration audio use case
                    /*audioBody.forEach(option => {
                        const langCode: string = option.getProperty("language")?.at(0).toUpperCase() || DEFAULT_LANGUAGE;
                        const audioLabel = option.getLabelFromSelfOrSource().getValue();

                        const clipId = setup.audio.narrationId = Document.generateId();
                        const clip = {
                            id: clipId,
                            name: audioLabel ?? "Narration Audio",
                            uris: {},
                            captionUris: {},
                            durations: {}
                        };
                        setup.audio.addAudioClip(clip);
                        const uri: string = option.getProperty("id");
                        clip.uris[langCode] = uri;
                        setup.audio.updateAudioClip(clipId);
                    });

                    if(narrativeCaption) {
                        narrativeCaption.getBody().forEach(option => {
                            const langCode: string = option.getProperty("language")?.at(0).toUpperCase() || DEFAULT_LANGUAGE;

                            if(option.isSoundCaption()) {
                                const clip = setup.audio.getAudioClip(setup.audio.narrationId);

                                if(clip) {
                                    clip.captionUris[langCode] = option.getProperty("id");
                                }
                                else {
                                    console.warn("Caption file not loaded - no corresponding audio clip.");
                                }
                            }
                        });
                    }*/
                });
            }

            // handle comments
            setup.viewer.ins.annotationsVisible.setValue(iiifComments.length > 0);
            iiifComments.forEach((comment) => {
                const target = comment.getTarget();
                const commentBody = comment.getBody()[0];

                _vec3a.set(0,0,0);
                const annotation = new VAnnotation(undefined);
                const data = annotation.data;

                if(target.isSpecificResource) {
                    
                    const selector = (target as SpecificResource).getSelector();

                    // position
                    if (selector && selector.isPointSelector) {
                        const position = selector.Location;
                        data.position = [position.x, position.y, position.z];
                        _vec3a.fromArray(data.position);
                    }
                }

                data.position = _vec3a.toArray();

                // direction
                const endPosition = commentBody.Position;
                if(endPosition) {
                    const labelSelector = (endPosition as SpecificResource).getSelector();
                    const labelPos = labelSelector.Location;
                    _vec3b.set(labelPos.x, labelPos.y, labelPos.z);
                    const labelDir = _vec3b.sub(_vec3a);
                    data.direction = labelDir.toArray();
                    data.scale = labelDir.length();
                }
                else {
                    models[0].localBoundingBox.getCenter(_vec3b);
                    data.direction = _vec3a.sub(_vec3b).toArray();
                    data.scale = 0.001;
                }

                // parse annotation audio and text content
                comment.getBody().forEach(option => {
                    const langCode: string = option.getProperty("language")?.at(0).toUpperCase() || DEFAULT_LANGUAGE; 

                    if(option.isSound()) {
                        // Add audio clip
                        const clipId = annotation.data.audioId || Document.generateId();
                        const audioLabel = option.getLabelFromSelfOrSource().getValue();
                        let clip = setup.audio.getAudioClip(clipId);
                        if(clip === undefined) {
                            clip = {
                                id: clipId,
                                name: audioLabel ?? "New Audio Element",
                                uris: {},
                                captionUris: {},
                                durations: {}
                            };
                            setup.audio.addAudioClip(clip);
                            annotation.data.audioId = clipId;
                            data.style = "Extended";
                        }
                        const uri: string = option.getProperty("id");
                        clip.uris[langCode] = uri;
                        setup.audio.updateAudioClip(clipId);
                    }
                    else if(option.isSoundCaption()) {
                        // skip caption processing so all audio is parsed first
                        return;
                    }
                    else {
                        const annoValue: string = option.Value;
                        const newLine = annoValue.indexOf('\n');
                        if(newLine >= 0) {
                            annotation.data.titles[langCode] = sanitizeHtml(annoValue.substring(0,newLine), {allowedTags: []});

                            const leadText = annoValue.substring(newLine+1);

                            // handle image parsing and assignment
                            if(leadText.indexOf("<img") >= 0) {
                                const safeText = sanitizeHtml(leadText, {allowedTags: ['img']});
                                let temp = document.createElement('div');
                                temp.innerHTML = safeText;
                                const image = temp.getElementsByTagName('img')[0];
                                annotation.data.imageUri = image.src;
                                annotation.data.imageAltText[langCode] = image.alt;
                            }

                            annotation.data.leads[langCode] = sanitizeHtml(leadText,
                                {
                                    allowedTags: [ 'b', 'i', 'em', 'strong', 'a', 'sup', 'sub' ],
                                    allowedAttributes: {
                                        'a': [ 'href', 'target' ]
                                    }
                                });
                            data.style = "Extended";
                        }
                        else {
                            annotation.data.titles[langCode] = sanitizeHtml(annoValue, {allowedTags: []});
                        }
                        }
                });

                // parse audio captions
                comment.getBody().forEach(option => {
                    const langCode: string = option.getProperty("language")?.at(0).toUpperCase() || DEFAULT_LANGUAGE;

                    if(option.isSoundCaption()) {
                        const clip = setup.audio.getAudioClip(annotation.data.audioId);

                        if(clip) {
                            clip.captionUris[langCode] = option.getProperty("id");
                        }
                        else {
                            console.warn("Caption file not loaded - no corresponding audio clip.");
                        }
                    }
                });
                
                // handle scope
                if(target.isSpecificResource) {
                    const scopes = comment.getProperty("scope");
                    if(scopes) {
                        scopes.forEach((scopeObj) => {
                            const anno = scene.getAnnotationById(scopeObj.id);
                            const obj = anno.getBody()[0];
                            const body = obj.isSpecificResource() ? obj.getSource() : obj;
                            
                            const type = (body as any).getType();
                            switch(type) {
                                case "perspectivecamera":
                                case "orthographiccamera":
                                    this.addAnnotationView(anno, annotation, scene, setup);
                                    break;
                                default:
                                    console.log("Unsupported IIIF scope annotation type: "+type);
                            }
                        });
                    }
                }

                const view = models[0].getGraphComponent(CVAnnotationView);
                view.addAnnotation(annotation);
                annotations[comment.id] = annotation;
            });

            // handle canvases
            iiifCanvases.forEach((canvas) => {
                const target = canvas.getTarget();
                if(target.isSpecificResource) {
                    const selector = (target as SpecificResource).__jsonld.selector[0];
                    const canvasBody = canvas.getBody()[0];
                    const canvasId = canvasBody.isSpecificResource() ? canvasBody.getSource().id : canvasBody.id;
                    const testCanvasObj = iiifManifest.manifest?.getSequences()[0]?.getCanvasById(canvasId);
                    const canvasObj = testCanvasObj ? testCanvasObj : canvasBody.isSpecificResource() ? new Canvas(canvasBody.getSource().__jsonld)
                        : null;
                    const width = canvasObj.getWidth();
                    const height = canvasObj.getHeight();

                    let corners : Vector3[] = [new Vector3(0, 0, 0), new Vector3(0, -height, 0), new Vector3(width, -height, 0),
                        new Vector3(width, 0, 0) ];

                    if(selector.type === "PolygonZSelector") {
                        const polygon = selector.value;
                        const startIdx = polygon.lastIndexOf("(") + 1;
                        const values = polygon.slice(startIdx, polygon.indexOf(")"));
                        const valueArray = values.split(" ");
                        corners.length = 0;
                        for(let i=0; i<valueArray.length; i+=3) {
                            corners.push(new Vector3(parseFloat(valueArray[i]), parseFloat(valueArray[i+1]), parseFloat(valueArray[i+2])));
                        }
                    }

                    const geometry = new BufferGeometry().setFromPoints(corners);
                    geometry.setIndex([0, 1, 2, 2, 3, 0]);
                    geometry.setAttribute( 'uv', new BufferAttribute( new Float32Array( [0,1,0,0,1,0,1,1] ), 2 ) );
                    geometry.computeVertexNormals();

                    // load image
                    const uri = canvasObj.getCanonicalImageUri();
                    const bgColor = canvasObj.getProperty("backgroundColor");
                    
                    assetReader.getTexture(uri).then(map => {
                        const canvasMesh = new Mesh(
                            geometry,
                            new MeshStandardMaterial({map: map, side: DoubleSide})
                        );
                        cvScene.object3D.add(canvasMesh);

                        // TODO: Get rid of this hack when we can support canvases as scenegraph nodes
                        manifestJson ??= JSON.parse(iiifManifest.manifestJson);
                        canvasMesh.userData["IIIFCanvas"] = manifestJson["items"].find(item => item.id === canvasId);

                        if(bgColor) {
                            _color.set(bgColor);
                            canvasMesh.material.onBeforeCompile = (shader) => {
                                shader.fragmentShader = shader.fragmentShader.slice(0,shader.fragmentShader.lastIndexOf('}')).concat(
                                    '\n \
                                    if (!gl_FrontFacing) {\n \
                                        gl_FragColor = vec4('
                                    + _color.toArray().toString() + 
                                    ', 1.0);\n \
                                    }\n \
                                    }'
                                )
                            }
                        }

                        canvasMesh.matrixAutoUpdate = false;
                        canvasMesh.matrix.copy(this.getIIIFBodyTransform(canvasBody, canvas));
                        canvasMesh.matrixWorldNeedsUpdate = true;

                        /*const modelNode = activeDoc.innerGraph.createCustomNode(NVNode);
                        cvScene.transform.addChild(modelNode.transform);
                        modelNode.createModel();

                        const model = modelNode.model;
                        model.object3D.add(canvasMesh);
                        //model.registerPickableObject3D(canvasMesh, true);*/
                    });
                }
            });

            const enableActions = [];
            let defaultCount = 0;
            iiifActivations.forEach((activation) => {
                const bodies = activation.getBody();
                let prevActionId = null;
                let meta = cvScene.getComponent(CVMeta, true);
                bodies.forEach((body, idx) => {
                    const actions = body.getAction();
                    const subject = scene.getAnnotationById(body.getSource().id);
                    const target = annos.find((anno) => {return anno.id === activation.getTarget().id});
                    const actvationTargetType = target.Body[0].getType().toString();
                    
                    actions.forEach((action) => {
                        const actionTarget = annos.find((anno) => {return anno.id === body.getSource().id});
                        const actionTargetType = actionTarget.Body[0].getType().toString();
                        // create base action
                        const newAction: IAction = { 
                            id: Document.generateId(), 
                            name: "Action"  + defaultCount++,
                            type: null,
                            trigger: (EActionTrigger[EActionTrigger.OnActionBegin]) as TActionTrigger,
                            enabled: true
                        };
                        switch(action) {
                            case "select":
                                const subjectType = subject.getBody()[0].getType();
                                // Handle activating annotation views
                                if(subjectType.includes("camera") && target.getProperty("motivation").includes("commenting")) {
                                    this.addAnnotationView(subject, annotations[target.id], scene, setup);
                                }    
                                break;
                            case "hide":
                            case "show":
                                const newStateId = uniqueId(6);
                                if(lightTypes.includes(actionTargetType as any)) {
                                    const lightTarget = lightList[actionTarget.id];
                                    const deltaPaths : string[] = [];
                                    deltaPaths.push(lightTarget.ins.enabled.group.linkable.id + "/" + lightTarget.ins.enabled.key);

                                    const newState: IDeltaState = {
                                        id: newStateId,
                                        values: [action === "show"],
                                        curve: EEasingCurve.EaseOutQuad,
                                        duration: 0,
                                        threshold: 0.5,
                                        title: "State"+(setup.snapshots.deltaStates.length + 1),
                                        paths: deltaPaths
                                    };
                        
                                    setup.snapshots.setState(newState);
                                    setup.snapshots.deltaStates.push(newState);
                                    newAction.type = EActionType[EActionType.StateChange] as TActionType;
                                }
                                else if(iiifComments.includes(actionTarget)) {
                                    newAction.type = (EActionType[action === "hide" ? EActionType.HideAnnotation : EActionType.ShowAnnotation]) as TActionType;
                                    newAction.actionAnnoId = annotations[actionTarget.id].id;
                                }
                                
                                newAction.stateId =  newStateId;

                                break;
                            case "enable":
                            case "disable":
                                if(iiifActivations.some(anno => anno.id === actionTarget.id)) {
                                    newAction.type = (EActionType[action === "enable" ? EActionType.EnableAction : EActionType.DisableAction]) as TActionType;
                                    enableActions.push({action: newAction, target: actionTarget.id});
                                }
                                break;
                            case "start":
                                if(actionTargetType === "model") {
                                    const anim = (body as SpecificResource).__jsonld.selector[0].value;
                                    const speed = (body as SpecificResource).__jsonld.selector[0].speed;

                                    newAction.type = EActionType[EActionType.PlayAnimation] as TActionType;
                                    newAction.animation = anim;
                                    newAction.style = EActionPlayStyle[EActionPlayStyle.Single] as TActionPlayStyle;
                                    newAction.speed = speed;
                                    newAction.clamp = true;
                                }
                                else if(actionTargetType === "sound" || actionTargetType === "audio") {
                                    newAction.type = EActionType[EActionType.PlayAudio] as TActionType;
                                    newAction.audioId = nodeMap[actionTarget.id];
                                }
                                break;
                            default:
                                console.log("Unsupported IIIF activation action: "+ action);
                        }

                        if(newAction.type) {
                            // Configure trigger
                            if(idx === 0) {
                                if(actvationTargetType === "model") {
                                    newAction.trigger = EActionTrigger[EActionTrigger.OnClick] as TActionTrigger;
                                    meta = modelList[target.id].getComponent(CVMeta, true);
                                }
                                else if(target.getProperty("motivation").includes("commenting")) {
                                    newAction.trigger = EActionTrigger[EActionTrigger.OnAnnotation] as TActionTrigger;
                                    newAction.annotationId = annotations[target.id].id;
                                    meta = cvScene.getGraphComponents(CVAnnotationView).find((view) => view.getAnnotationById(annotations[target.id].id)).getComponent(CVModel2).getComponent(CVMeta, true);
                                }
                            }
                            else {
                                newAction.triggerDetail = prevActionId;
                            }

                            meta.actions.items = [newAction];
                            actionList[activation.id] ??= newAction;
                            prevActionId = newAction.id;
                        }
                    });
                });

                if(activation.getProperty("behavior")?.includes("disabled")) {
                    actionList[activation.id].enabled = false;
                }
            });
            // Configure enable/disable actions
            enableActions.forEach((action) => {
                action.action.actionTargetId = actionList[action.target].id;
            });
        });
      });
      
      setup.ins.saveState.set();
      
      this.application = null;
  }

  private getIIIFBodyTransform(body: any, annotation: any) : Matrix4
  {
      _mat4a.identity();
      if (body.isSpecificResource()) {
          const transforms = (body as SpecificResource).getTransform() || [];
          transforms.forEach((transform) => {
              _mat4b.identity();
              if(transform.isTranslateTransform) {
                  const translation = (transform as TranslateTransform).getTranslation() as any;
                  if (translation) {
                      _vec3a.set(translation.x,translation.y,translation.z);
                      _mat4b.setPosition(_vec3a);
                  }
              }
              else if (transform.isRotateTransform) {
                  const rotation = (transform as RotateTransform).getRotation() as any;
                  _euler.set(rotation.x*math.DEG2RAD,rotation.y*math.DEG2RAD,rotation.z*math.DEG2RAD, "XYZ");
                  _mat4b.makeRotationFromEuler(_euler);
              }
              else if(transform.isScaleTransform) {
                  const scale = (transform as ScaleTransform).getScale() as any;
                  _mat4b.makeScale(scale.x,scale.y,scale.z);
              }
              _mat4a.premultiply(_mat4b);
          });                        
      }

      const target = annotation.getTarget();
      if(target && target.isSpecificResource) {
          const selector = target.getSelector();
          if(selector && selector.isPointSelector) {
              _mat4b.identity();
              _mat4b.setPosition(selector.Location.x, selector.Location.y, selector.Location.z);
              _mat4a.premultiply(_mat4b);
          }
      }

      return _mat4a;
  }

  private getIIIFLookAtTransform(body: any, scene: any, eye: Vector3, up: Vector3) : Matrix4
  {
      _mat4a.identity();
      if (body.LookAt?.isPointSelector) {
          const lookAt = body.LookAt?.Location;

          _mat4a.lookAt(eye,lookAt,up);
          return _mat4a;
      }
      else if(body.LookAt?.id) {
          const anno = scene.getAnnotationById(body.LookAt.id);
          _vec3b.set(anno.LookAtLocation.x,anno.LookAtLocation.y,anno.LookAtLocation.z);

          _mat4a.lookAt(eye,_vec3b,up);
          return _mat4a;
      }
      return null;
  }

  private addAnnotationView(camera: any, annotation: VAnnotation, scene: Scene, setup: CVSetup) {
    const cameraBody = camera.getBody()[0];
    _mat4b.copy(this.getIIIFBodyTransform(cameraBody, camera));

    _vec3a.setFromMatrixPosition(_mat4b);
    const transform = this.getIIIFLookAtTransform(cameraBody, scene, _vec3a, _upVector);

    _euler.setFromRotationMatrix(transform ? transform : _mat4b, "YXZ");
    _vec3b.setFromEuler(_euler).multiplyScalar(math.RAD2DEG);
    _vec3a.applyMatrix4(_mat4b.makeRotationFromEuler(_euler).invert());

    // add view to annotation
    const machine = setup.snapshots;
    const props = machine.getTargetProperties();
    const orbitIdx = props.findIndex((elem) => {return elem.name == "Orbit"});
    const offsetIdx = props.findIndex((elem) => {return elem.name == "Offset"});

    const values = machine.getCurrentValues();
    values[offsetIdx] = _vec3a.toArray();
    values[orbitIdx] = _vec3b.toArray();
    const id = machine.setState({
        values: values,
        curve: EEasingCurve.EaseOutQuad,
        duration: 1.0,
        threshold: 0.5,
    });
    annotation.set("viewId", id);
  }
}

// Adapted from https://github.com/JulieWinchester/iiif-threejs-demo/blob/main/src/iiif.js
class IIIFManifest {

    manifestJson: string = null;
    manifestUrl: string = null;
    manifest: Manifest = null;
    scenes: Scene[] = null;

    constructor(manifest) {
      // Is manifest JSON or URL?
      if (isJsonString(manifest)) {
        this.manifestJson = manifest;
        this.manifestUrl = null;
        this.manifest = parseManifest(manifest) as Manifest;
      } else {
        this.manifestJson = null;
        this.manifestUrl = manifest;
      }
    }

    async loadManifest() {
      if (this.manifestUrl)
        this.manifestJson = await loadManifest(this.manifestUrl);

      if (this.manifestJson)
        this.manifest = await parseManifest(this.manifestJson) as Manifest;

      if (this.manifest)
        this.scenes = this.manifest?.getSequences()[0]?.getScenes() || [];
    }

    annotationsFromScene(scene: Scene) {
      // get manifest annotations
      const manifestAnnoPages = (this.manifest.__jsonld.annotations || []).filter((annoPage) => annoPage && annoPage.type === "AnnotationPage").map(
        (annotationPage) => new AnnotationPage(annotationPage, this.manifest.options)
      ) as AnnotationPage[];

      const manifestAnnos = [];
      manifestAnnoPages.forEach((page) => {
        const annos = page.getItems();//.filter((anno) => (anno as any).target.type === "Scene");
        manifestAnnos.push(...annos.map(
          (annotation) => new Annotation(annotation, this.manifest.options)
        ));
      });

      return scene?.getContent().concat(scene?.getNonContentAnnotations()).concat(manifestAnnos) || [];
    }
  }

  function isJsonString(str) {
    try {
      JSON.parse(str);
    } catch (e) {
      return false;
    }
    return true;
  }