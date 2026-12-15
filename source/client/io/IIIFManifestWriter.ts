/**
 * 3D Foundation Project
 * Copyright 2026 Smithsonian Institution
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

import math from "@ff/three/math";
import NVNode from "client/nodes/NVNode";
import CVSpotLight from "client/components/lights/CVSpotLight";
import { EProjection } from "@ff/three/UniversalCamera";
import { Matrix4, Vector3, Euler, Color, Quaternion, Mesh } from "three";
import { ELanguageType, EUnitType } from "client/schema/common";
import CVAnnotationView from "client/components/CVAnnotationView";
import CVDocument from "client/components/CVDocument";
import CVBackground from "client/components/CVBackground";
import { EAssetType } from "client/schema/model";
import CVAssetManager from "client/components/CVAssetManager";
import CVStandaloneFileManager from "client/components/CVStandaloneFileManager";
import documentTemplate from "client/templates/default.svx.json";
import CVStoryApplication from "client/components/CVStoryApplication";
import unitScaleFactor from "client/utils/unitScaleFactor";
import { DEFAULT_SYSTEM_ASSET_PATH } from "client/components/CVAssetReader";
import CVMeta from "client/components/CVMeta";
import { EActionTrigger, EActionType, IAction, TActionTrigger, TActionType } from "client/schema/meta";
import { Dictionary } from "@ff/core/types";
import CVModel2 from "client/components/CVModel2";
import CVSetup from "client/components/CVSetup";
import Component from "@ff/graph/Component";

////////////////////////////////////////////////////////////////////////////////

const _vec3a = new Vector3();
const _vec3b = new Vector3();
const _euler = new Euler();
const _color = new Color();
const _quat = new Quaternion();
const _mat4 = new Matrix4();

export default class IIIFManifestWriter {
    application: CVStoryApplication = null;

    static readonly iiifUnhandledLights = ["CVRectLight", "CVHemisphereLight"];

    constructor(application: CVStoryApplication) {
      this.application = application;
    }

    protected get assetManager() {
        return this.application.system.getMainComponent(CVAssetManager);
    }
    protected get standaloneFileManager() {
        return this.application.system.getComponent(CVStandaloneFileManager, true);
    }

    constructIIIFManifest(cvDocument: CVDocument) : string {
        const background = cvDocument.getInnerComponents(CVBackground)[0];
        const setup = cvDocument.setup;
        const counts = {
            anno: 0,
            page: 2,
            light: 0,
            camera: 0
        };
        const nodeMap: Dictionary<string> = {};

        _color.setRGB(background.ins.color0.value[0],background.ins.color0.value[1],background.ins.color0.value[2]);

        const jsonObj = {};
        jsonObj["@context"] = "http://iiif.io/api/presentation/4/context.json";
        jsonObj["id"] = "https://example.org/iiif/3d/3d_scene.json";
        jsonObj["type"] = "Manifest";
        jsonObj["label"] = {};
        // add summary if available
        const summary = cvDocument.meta.collection.get("IIIFManifestSummary");
        if(summary !== undefined) {
            jsonObj["summary"] = { "en": [summary] };
        }
        jsonObj["items"] = [{}];

        // add multilingual title
        cvDocument.setup.language.sceneLanguages.forEach(language => {
            jsonObj["label"][ELanguageType[language.id].toLowerCase()] = [cvDocument.titleIn(language.id)];
        }); 

        const iiifScene = jsonObj["items"][0];
        iiifScene["id"] = "https://example.org/iiif/scene1";
        iiifScene["type"] = "Scene";
        iiifScene["label"] = { "en": [cvDocument.root.name || "3D Scene"] };
        iiifScene["spatialScale"] = {
            "type": "Quantity",
            "quantityValue": unitScaleFactor(cvDocument.root.scene.ins.units.getValidatedValue(), EUnitType.m),
            "unit": "m"
        }
        iiifScene["backgroundColor"] = "#"+_color.getHexString("srgb-linear");
        iiifScene["items"] = [{}];
        iiifScene["annotations"] = [{}]; 

        const annotationPage = iiifScene["items"][0];
        annotationPage["id"] = "https://example.org/iiif/scene1/page/p1/1";
        annotationPage["type"] = "AnnotationPage";
        annotationPage["items"] = [];

        const commentPage = iiifScene["annotations"][0];
        commentPage["id"] = "https://example.org/iiif/scene1/page/p2/1";
        commentPage["type"] = "AnnotationPage";
        commentPage["items"] = [];

        // serialize node tree
        this.parseChildNodes(cvDocument, cvDocument.root.transform.children, nodeMap, iiifScene, annotationPage, commentPage, counts);

        // look for IIIF canvases to export
        // TODO: Get rid of userData hack when we can support canvases as scenegraph nodes
        cvDocument.root.scene.object3D.traverse(node => {
            if (node.type === "Mesh" && node.userData["IIIFCanvas"]) {
                const canvasObj = node.userData["IIIFCanvas"];
                jsonObj["items"].push(canvasObj);

                let selector = "POLYGONZ((";
                (node as Mesh).geometry.attributes.position.array.forEach((point, idx) => {
                    selector += this.roundNumber(point, 6).toString();
                    selector += idx % 3 === 2 && idx != 11 ? ", " : " ";
                });
                selector = selector.trim() + "))";

                const canvasAnno = {
                    id: "https://example.org/iiif/3d/anno"+ (++counts.anno),
                    type: "Annotation",
                    motivation: ["painting"],
                    body: { 
                        id: canvasObj.id,
                        type: "Canvas"
                    },
                    target: {
                        type: "SpecificResource",
                        source: {
                            id: iiifScene.id,
                            type: "Scene"
                        },
                        selector: [
                            {
                                type: "PolygonZSelector",
                                value: selector
                            }
                        ]
                    }                            
                };

                annotationPage["items"].push(canvasAnno);
            }
        });

        // add narration audio
        const audio = setup.audio;
        if(audio.narrationId.length) {
            this.addAudioAnnotation(audio.narrationId, iiifScene.id, annotationPage, commentPage, counts, nodeMap);
        }

        //-- process actions --//
        //
        // gather actions
        const actions : IAction[] = [];
        const models = cvDocument.innerGraph.getComponents(CVModel2);
        models.forEach(model => {
            const meta = model.node.getComponent(CVMeta, true);
            if(meta) {
                actions.push(...meta.actions.items);
            }
        });

        // generate action lists per activating annotation
        commentPage["items"].forEach(item => {
            if(item["motivation"]?.includes("activating")) {
                const triggerAction = Object.keys(nodeMap).find(key => nodeMap[key] === item.id);
                const action = actions.find(elem => elem.id === triggerAction);

                const targets = this.getActionTarget(action, nodeMap);
                targets.forEach(target => {
                    const iiifAction = {
                        "type": "SpecificResource",
                        "source": {
                            "id": target,
                            "type": "Annotation"
                        },
                        "action": [this.getActionType(action)]
                    }

                    item.body.items.push(iiifAction);  // add trigger action
                });

                if(!action.enabled) {
                    item["behavior"] = ["disabled"];
                }

                // add any dependent actions
                const dependentActions = actions.filter(elem => elem.trigger === EActionTrigger[EActionTrigger.OnActionEnd] as TActionTrigger ||
                    elem.trigger === EActionTrigger[EActionTrigger.OnActionBegin] as TActionTrigger
                );
                dependentActions.filter(elem => elem.type === (EActionType[EActionType.PlayAudio] as TActionType)).forEach(
                    action => this.addAudioAnnotation(action.audioId, iiifScene.id, annotationPage, commentPage, counts, nodeMap));
                this.addDependentActions(dependentActions, action, nodeMap, item);
            }
        });

        // remove comment page element if items are empty
        if(commentPage["items"].length == 0) {
            delete iiifScene["annotations"];
        }

        return JSON.stringify(jsonObj, null, 2);
    }

    protected parseChildNodes(cvDocument: CVDocument, nodes, nodeMap, scene, annotationPage, commentPage, counts) {
        const children = nodes.map(child => child.node).filter(node => node.is(NVNode)) as NVNode[];
        const setup = cvDocument.setup;
        //const sceneDefaultLang = ELanguageType[setup.language.ins.primarySceneLanguage.value];

        children.forEach(child => {
            const annotation = {
                id: "https://example.org/iiif/3d/anno"+ (++counts.anno),
                type: "Annotation",
                motivation: ["painting"],
                body: { type: "SpecificResource"},
                target: {
                    type: "SpecificResource",
                    id: "https://example.org/iiif/3d/anno"+ counts.anno + "/target",
                    source: {
                        id: scene.id,
                        type: "Scene"
                    }
                }                            
            };
            // unique id required for body
            annotation.body["id"] = annotation.id + "/body";

            if (child.model) {
                const asset = child.model.activeDerivative.findAsset(EAssetType.Model)
                const url = this.assetManager.getAssetUrl(asset.data.uri);

                // add source
                const source = {
                    id: this.standaloneFileManager ? this.standaloneFileManager.blobUrlToFileUrl(url) || url : url,
                    type: "Model",
                    label: {"en": [child.model.ins.name.value]},
                    format: asset.data.mimeType
                }
                annotation.body["source"] = source;

                // add transform
                this.setTransform(annotation, child.model.object3D.matrixWorld);

                // process annotations
                const annotations = child.model.getComponent(CVAnnotationView);
                annotations.getAnnotations().forEach(anno => {
                    const sprite = annotations.getSprite(anno);
                    sprite.matrixWorld.decompose(_vec3a, _quat, _vec3b);

                    const comment = {
                        "id": "https://example.org/iiif/3d/anno" + (++counts.anno),
                        "type": "Annotation",
                        "motivation": ["commenting"],
                        "body": {
                            "id": "https://example.org/iiif/3d/anno" + counts.anno + "/body",
                            "type": "List",
                            "items": []
                        },
                        "target": {
                            "type": "SpecificResource",
                            "source": {
                                "id": scene["id"],
                                "type": "Scene"
                            },
                            "selector": [
                                {
                                    "type": "PointSelector",
                                    "x": this.roundNumber(_vec3a.x, 6),
                                    "y": this.roundNumber(_vec3a.y, 6),
                                    "z": this.roundNumber(_vec3a.z, 6),
                                }
                            ]
                        }
                    }
                    // unique id required for target
                    comment.target["id"] = annotation.id + "/target";

                    // add anno view to scope if needed
                    if(anno.data.viewId) {
                        /*const contentAnno = {
                            "id": "https://example.org/iiif/3d/anno" + (counts.anno) + "/scope1",
                            "type": "Annotation",
                            "motivation": ["contentState"],
                            "target": {
                                "id": scene.id,
                                "type": "Scene",
                                "items": [
                                    {
                                        "id": "https://example.org/iiif/scene1/page/p" + (++counts.page) + "/1",
                                        "type": "AnnotationPage",
                                        "items": []
                                    }
                                ]
                            }
                        }
                        const items = contentAnno["target"]["items"][0]["items"];*/
                        const viewAnno = {
                            id: "https://example.org/iiif/3d/anno"+ (++counts.anno),
                            type: "Annotation",
                            motivation: ["painting"],
                            body: { type: "SpecificResource"},
                            target: {
                                id: "https://example.org/iiif/3d/anno"+ counts.anno + "/target",
                                type: "SpecificResource",
                                source: {
                                    id: scene.id,
                                    type: "Scene"
                                }
                            }                            
                        };

                        // add camera
                        const source = {
                            id: "https://example.org/iiif/3d/cameras/" + (++counts.camera),
                            type: "PerspectiveCamera"
                        };
                        
                        viewAnno.body["source"] = source;
                        // add transform
                        const machine = setup.snapshots;
                        const props = machine.getTargetProperties();
                        const orbitIdx = props.findIndex((elem) => {return elem.name == "Orbit"});
                        const offsetIdx = props.findIndex((elem) => {return elem.name == "Offset"});
                        const state = machine.getState(anno.data.viewId);
                        _vec3a.fromArray(state.values[orbitIdx]).multiplyScalar(math.DEG2RAD);
                        _vec3b.fromArray(state.values[offsetIdx]);
                        math.composeOrbitMatrix(_vec3a, _vec3b, _mat4);
                        this.setTransform(viewAnno, _mat4);

                        annotationPage["items"].push(viewAnno);

                        comment["scope"] = [{
                            id: viewAnno.id,
                            type: "Annotation"
                        }];

                        //items.push(viewAnno);
                        //comment["target"]["scope"] = contentAnno;
                    }

                    // add annotation text content
                    const textChoice = { "type": "Choice", "items": [] };
                    setup.language.sceneLanguages.forEach(language => {
                        let content = (anno.titleIn(language.id)?.length > 0 ? anno.titleIn(language.id) : "Untitled");

                        // add image if needed
                        if(anno.data.imageUri) {
                            const uri = this.assetManager.getAssetUrl(anno.data.imageUri);
                            const mappedUri = uri.startsWith("blob") ? this.standaloneFileManager.blobUrlToFileUrl(uri) : uri;
                            content += "\n<img style=\"max-height: 120px; max-width: 100%\" alt=\"" + anno.imageAltText + "\" src=\"" + mappedUri +"\">";
                            /*if(anno.imageCredit) {
                                content += "<div>" + anno.imageCredit + "</div>";
                            }*/
                        }

                        content += (anno.leadIn(language.id)?.length > 0 ? "\n" + anno.leadIn(language.id) : "");

                        const hasTags = /<\/?[a-z][\s\S]*>/i.test(content);
                        if(hasTags && content[0] !== "<") {
                            // Spec requires opening and closing tags for any html content
                            content = "<p>" + content + "</p>";
                        }

                        const textBody = {
                            "type": "TextualBody",
                            "value": content,
                            "language": [ELanguageType[language.id].toLowerCase()],
                            "format": hasTags ? "text/html" : "text/plain"
                        }
                        textChoice["items"].push(textBody);
                    });
                    comment["body"]["items"].push(textChoice);

                    // add annotation audio content
                    if(anno.data.audioId) {
                        const audioChoice = { "type": "Choice", "items": [] };
                        const capChoice = { "type": "Choice", "items": [] };
                        const audioManager = setup.audio;
                        const clip = audioManager.getAudioClip(anno.data.audioId);

                        if(clip !== undefined) {
                            setup.language.sceneLanguages.forEach(language => {
                                const id = clip.uris[ELanguageType[language.id]];
                                const capId = clip.captionUris[ELanguageType[language.id]];

                                if(id) {
                                    const audioBody = {
                                        "id": this.assetManager.getAssetUrl(id),
                                        "type": "Sound",
                                        "label": {"en": [clip.name]},
                                        "language": [ELanguageType[language.id].toLowerCase()],
                                        "format": "audio/mp3",
                                        "duration": clip.durations[ELanguageType[language.id]]
                                    }
                                    audioChoice["items"].push(audioBody);
                                }

                                if(capId) {
                                    const capBody = {
                                        "id": this.assetManager.getAssetUrl(capId),
                                        "type": "Text",
                                        "language": [ELanguageType[language.id].toLowerCase()],
                                        "format": "text/vtt",
                                        "duration": clip.durations[ELanguageType[language.id]]
                                    }
                                    capChoice["items"].push(capBody);
                                }
                            });
                            comment["body"]["items"].push(audioChoice);
                            capChoice["items"].length > 0 ? comment["body"]["items"].push(capChoice) : null;
                        }
                    }

                    // add end position if needed
                    if(sprite.typeName === "Extended" || sprite.typeName === "Standard") {
                        sprite.matrixWorld.decompose(_vec3a, _quat, _vec3b);
                        const scale = _vec3b.x * anno.data.scale;
                        _vec3b.fromArray(anno.data.direction).normalize();
                        _vec3a.addScaledVector(_vec3b, scale);

                        const positionObj = {
                            "type": "SpecificResource",
                            "source": {
                                "id": scene.id,
                                "type": "Scene"
                            },
                            "selector": [{
                                "type": "PointSelector",
                                "x": this.roundNumber(_vec3a.x, 6),
                                "y": this.roundNumber(_vec3a.y, 6),
                                "z": this.roundNumber(_vec3a.z, 6)
                            }]
                        }
                        comment["body"]["items"][0]["items"][0]["position"] = positionObj;
                    }

                    comment["body"]["items"].length > 0 ? commentPage["items"].push(comment) : null;
                    nodeMap[anno.id] = comment.id;
                });

                // process actions
                const meta = child.model.node.getComponent(CVMeta, true);
                if(meta) {
                    const actions = meta.actions.items;
                    actions.forEach(action => {
                        switch(action.trigger) {
                            case "OnClick":
                            case "OnAnnotation":
                                const activatingAnno = {
                                    "id": "https://example.org/iiif/scene/switch/scene-1/annos/1/activating-" + (++counts.anno),
                                    "type": "Annotation",
                                    "motivation": [
                                      "activating"
                                    ],
                                    "target": {
                                      "id": action.trigger === "OnClick" ? annotation.id : nodeMap[action.annotationId],
                                      "type": "Annotation"
                                    },
                                    "body": {
                                      "type": "List",
                                      "items": []
                                    }
                                }
                                commentPage["items"].push(activatingAnno);
                                nodeMap[action.id] = activatingAnno.id;
                                break;
                        }
                    });
                }

                nodeMap[child.model.id] = annotation.id;
            }

            if (child.camera) {
                // early out if no default camera has been saved
                if(JSON.stringify(setup.setupCache.navigation.orbit) === JSON.stringify(documentTemplate.setups[0].navigation.orbit)) {
                    counts.anno--;
                    return;
                }

                // add source
                const source = {
                    id: "https://example.org/iiif/3d/cameras/" + (++counts.camera),
                    type: child.camera.ins.projection.getValidatedValue() === EProjection.Perspective ? "PerspectiveCamera" : "OrthographicCamera"
                }
                annotation.body["source"] = source;

                // add transform
                _vec3a.fromArray(setup.setupCache.navigation.orbit.orbit).multiplyScalar(math.DEG2RAD);
                _vec3b.fromArray(setup.setupCache.navigation.orbit.offset);
                math.composeOrbitMatrix(_vec3a, _vec3b, _mat4);
                this.setTransform(annotation, _mat4);

                nodeMap[child.camera.id] = annotation.id;
            }

            if (child.light) {
                const light = child.light;

                // check unhandled light types
                if(IIIFManifestWriter.iiifUnhandledLights.includes(light.typeName)) {
                    counts.anno--;
                    return;
                }

                // add source
                const source = {
                    type: light.typeName.substring(2),
                    label: {"en": [light.node.name]},
                    intensity: {"type": "Quantity", "quantityValue": light.ins.intensity.value, "unit": "relative"}
                };
                if(light.typeName != "CVEnvironmentLight") {
                    _color.setRGB(light.ins.color.value[0],light.ins.color.value[1],light.ins.color.value[2]);
                    source["color"] = "#"+_color.getHexString("srgb-linear");
                    source["id"] = "https://example.org/iiif/3d/lights/" + (++counts.light);
                    light.typeName == "CVSpotLight" ? source["angle"] = (light as CVSpotLight).ins.angle.value : null;
                }
                else {
                    let mapName = setup.environment.getEnvMapOption(setup.environment.ins.imageIndex.value);
                    if(setup.environment.ins.imageIndex.value < 3)  {
                        mapName = DEFAULT_SYSTEM_ASSET_PATH + mapName;
                    }

                    source["type"] = "ImageBasedLight"
                    source["environmentMap"] = {
                        "id": mapName,
                        "type": "Image",
                        "profile": "equirectangular",
                        "format": "image/vnd.radiance"
                    }
                }
                annotation.body["source"] = source;

                // add transform
                this.setTransform(annotation, child.transform.object3D.matrix);

                if(!light.ins.enabled.value) {
                    annotation["behavior"] = ["hidden"];
                }

                nodeMap[child.light.id] = annotation.id;
            }

            if (child.model || child.light || child.camera) { 
                annotationPage["items"].push(annotation);
            }
            else {
                counts.anno--;
            }

            if (child.transform.children) {
                this.parseChildNodes(cvDocument, child.transform.children, nodeMap, scene, annotationPage, commentPage, counts);
            }
        });
    }

    protected setTransform(annotation, matrix) {
        const transformMatrix = matrix;
        transformMatrix.decompose(_vec3a, _quat, _vec3b);
        _euler.setFromQuaternion(_quat);

        const transform = annotation.body["transform"] = [];
        if(_vec3b.x != 1 || _vec3b.y != 1 || _vec3b.z != 1) {
            transform.push({
                "type": "ScaleTransform",
                "x": this.roundNumber(_vec3b.x, 6),
                "y": this.roundNumber(_vec3b.y, 6),
                "z": this.roundNumber(_vec3b.z, 6)
            });
        }
        if(_euler.x != 0 || _euler.y != 0 || _euler.z != 0) {
            transform.push({
                "type": "RotateTransform",
                "x": this.roundNumber(_euler.x*math.RAD2DEG, 6),
                "y": this.roundNumber(_euler.y*math.RAD2DEG, 6),
                "z": this.roundNumber(_euler.z*math.RAD2DEG, 6)
            });
        }
        if(_vec3a.length() != 0) {
            transform.push({
                "type": "TranslateTransform",
                "x": this.roundNumber(_vec3a.x, 6),
                "y": this.roundNumber(_vec3a.y, 6),
                "z": this.roundNumber(_vec3a.z, 6)
            });
        }

        // remove transform element if empty
        if(transform.length == 0) {
            delete annotation.body["transform"];
        }
    }

    protected roundNumber(num: number, digits: number) {
        return Math.round(num * Math.pow(10, digits)) / Math.pow(10, digits);
    }

    // Action parsing helpers
    protected getActionType(action: IAction) : string {
        switch(action.type) {
            case "PlayAnimation":
            case "PlayAudio":
                return "start";
            case "ShowAnnotation":
                return "show";
            case "HideAnnotation":
                return "hide";
            case "StateChange":
                // TODO: handle more than one state change type
                return this.getStateChangeTypes(action)[0];
            case "EnableAction":
                return "enable";
            case "DisableAction":
                return "disable";
            default:
                console.log("Unsupported Voyager action type: "+action.type);
                return null;
        }
    }

    protected getActionTarget(action: IAction, nodeMap: Dictionary<string>) : string[] {
        switch(action.type) {
            case "ShowAnnotation":
            case "HideAnnotation":
                return nodeMap[action.actionAnnoId]?.split("\x1F") || ["https://example.org/missing-target"];
            case "EnableAction":
            case "DisableAction":
                return [nodeMap[action.actionTargetId]];
            case "StateChange":
                // TODO: handle more than one state change target
                return [nodeMap[this.getStateChangeTargets(action)[0].id]];
            case "PlayAnimation":
                const cvDocument = this.application.system.getComponent(CVDocument);
                const models = cvDocument.innerGraph.getComponents(CVModel2);
                let returnVal = "No Target Found!";
                models.forEach(model => {
                    const meta = model.node.getComponent(CVMeta, true);
                    if(meta && meta.actions.items.some(item => action.id === item.id)) {
                        returnVal =  nodeMap[model.id];
                    }
                });
                return [returnVal];
            case "PlayAudio":
                return [nodeMap[action.audioId]];
        }
    }

    protected getStateChangeTargets(action: IAction) : Component[] {
        const setup = this.application.system.getComponent(CVSetup);
        const stateChange = setup.snapshots.deltaStates.find(state => state.id === action.stateId);
        const returnList = [];
        if(stateChange) {
            stateChange.paths.forEach(path => {
                const pathTokens = path.split('/');
                const component = this.application.system.components.getById(pathTokens[0]);
                if(component) {
                    returnList.push(component);
                }
            });
            return returnList;
        }
        return null;
    }

    protected getStateChangeTypes(action: IAction) : string[] {
        const setup = this.application.system.getComponent(CVSetup);
        const stateChange = setup.snapshots.deltaStates.find(state => state.id === action.stateId);
        const returnList = [];
        if(stateChange) {
            stateChange.paths.forEach((path, idx) => {
                const pathTokens = path.split('/');
                if(pathTokens[1] === "enabled") {
                    returnList.push(stateChange.values[idx] ? "show" : "hide");
                }
            });
            return returnList;
        }
        return null;
    }

    protected addDependentActions(actionList: IAction[], currAction: IAction, nodeMap: Dictionary<string>, activatingAnnotation) {
        const nextIdx = actionList.findIndex(action => action.triggerDetail === currAction.id);

        if(nextIdx >= 0) {
            const nextAction = actionList.splice(nextIdx, 1)[0];

            const targets = this.getActionTarget(nextAction, nodeMap);
            targets.forEach(target => {
                const iiifAction = {
                    "type": "SpecificResource",
                    "source": {
                        "id": target,
                        "type": "Annotation"
                    },
                    "action": [this.getActionType(nextAction)]
                }

                if(nextAction.type === "PlayAnimation") {
                    iiifAction["selector"] = [
                        {
                        "type": "AnimationSelector",
                        "value": nextAction.animation,
                        "speed": nextAction.speed
                        }
                    ]
                }

                activatingAnnotation.body.items.push(iiifAction);
            });
            this.addDependentActions(actionList, nextAction, nodeMap, activatingAnnotation);
        }
    }


    protected addAudioAnnotation(audioId: string, sceneId: string, annotationPage, commentPage, counts, nodeMap: Dictionary<string>) : string {
        if(Object.keys(nodeMap).includes(audioId)) {
            return nodeMap[audioId];
        }

        const setup = this.application.system.getComponent(CVSetup);
        const clip = setup.audio.getAudioClip(audioId);

        if(clip !== undefined) {
            const audioChoice = { "type": "Choice", "items": [] };
            const capChoice = { "type": "Choice", "items": [] };

            setup.language.sceneLanguages.forEach(language => {
                const id = clip.uris[ELanguageType[language.id]];
                const capId = clip.captionUris[ELanguageType[language.id]];

                if(id) {
                    const audioBody = {
                        "id": this.assetManager.getAssetUrl(id),
                        "type": "Sound",
                        "label": {"en": [clip.name]},
                        "language": [ELanguageType[language.id].toLowerCase()],
                        "format": "audio/mp3",
                        "duration": clip.durations[ELanguageType[language.id]]
                    }
                    audioChoice["items"].push(audioBody);
                }

                if(capId) {
                    const capBody = {
                        "id": this.assetManager.getAssetUrl(capId),
                        "type": "Text",
                        "language": [ELanguageType[language.id].toLowerCase()],
                        "format": "text/vtt",
                        "duration": clip.durations[ELanguageType[language.id]]
                    }
                    capChoice["items"].push(capBody);
                }
            });

            const audioAnnotation = {
                id: "https://example.org/iiif/3d/anno"+ (++counts.anno),
                type: "Annotation",
                motivation: ["painting"],
                body: audioChoice,
                target: sceneId,                          
            };
            annotationPage["items"].push(audioAnnotation);

            nodeMap[audioId] = audioAnnotation.id;
            
            if(capChoice["items"].length > 0) {
                const capAnnotation = {
                    id: "https://example.org/iiif/3d/anno"+ (++counts.anno),
                    type: "Annotation",
                    motivation: ["supplementing"],
                    body: capChoice,
                    target: sceneId,                          
                };
                commentPage["items"].push(capAnnotation);
            }

            return audioAnnotation.id;
        }
    }
}