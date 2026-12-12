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

import { Node, types } from "@ff/graph/Component";

import CComponentProvider, {
    EComponentScope,
    IActiveComponentEvent,
    IScopedComponentsEvent
} from "@ff/graph/components/CComponentProvider";

import CVDocument, { IDocument } from "./CVDocument";

////////////////////////////////////////////////////////////////////////////////

export type IActiveDocumentEvent = IActiveComponentEvent<CVDocument>;
export type IDocumentsEvent = IScopedComponentsEvent;

export default class CVDocumentProvider extends CComponentProvider<CVDocument>
{
    static readonly typeName: string = "CVDocumentProvider";
    static readonly componentType = CVDocument;

    protected static readonly outs = {
        activeDocument: types.Object("Documents.Active", CVDocument),
        changedDocuments: types.Event("Documents.Changed"),
    };

    outs = this.addOutputs(CVDocumentProvider.outs);

    constructor(node: Node, id: string)
    {
        super(node, id);
        this.scope = EComponentScope.Node;
    }

    createDocument(data?: IDocument, path?: string)
    {
        const document = this.node.createComponent(CVDocument);
        this.activeComponent = document;

        if (data) {
            document.openDocument(data, path);
        }

        return document;
    }

    /**
     * Creates a document from the given data and makes it the active document once it's open,
     * disposing of the previous one. Unlike amendDocument, nothing carries over from the current
     * document, so the same data always gives the same document. The template supplies what the
     * data leaves out: the setup features it lacks or, when merging, the whole scene the data's
     * nodes are added to (lights and camera).
     */
    replaceDocument(data: IDocument, path: string, template: IDocument, merge: boolean)
    {
        const document = this.node.createComponent(CVDocument);

        if (merge) {
            document.openDocument(template);
            document.openDocument(data, path, true);
        }
        else {
            document.openDocument(withTemplateSetup(data, template), path);
        }

        const previous = this.activeComponent;
        this.activeComponent = document;
        previous?.dispose();

        return document;
    }

    amendDocument(data: IDocument, path: string, merge: boolean)
    {
        const document = this.activeComponent;
        if (!document) {
            throw new Error("no active document, can't amend");
        }

        document.openDocument(data, path, merge);
        return document;
    }

    refreshDocument()
    {
        // emit an event to indicate the active document has changed in place.
        this.emit<IActiveDocumentEvent>({ type: "active-component", previous: null, next: this.activeComponent });
    }

    appendModel(modelPath: string, quality: string): CVDocument
    {
        const document = this.activeComponent;
        if (!document) {
            throw new Error("no active document, can't append model");
        }

        document.appendModel(modelPath, quality);
        return document;
    }

    appendGeometry(geoPath: string, colorMapPath?: string,
                   occlusionMapPath?: string, normalMapPath?: string, quality?: string)
    {
        const document = this.activeComponent;
        if (!document) {
            throw new Error("no active document, can't append geometry");
        }

        document.appendGeometry(geoPath, colorMapPath, occlusionMapPath, normalMapPath, quality);
        return document;
    }

    removeActiveDocument()
    {
        const document = this.activeComponent;
        if (document) {
            document.dispose();
        }
    }

    protected activateComponent(document: CVDocument)
    {
        document.ins.visible.setValue(true);
        document.ins.active.setValue(true);
    }

    protected deactivateComponent(document: CVDocument)
    {
        document.ins.visible.setValue(false);
        document.ins.active.setValue(false);

    }

    protected onActiveComponent(previous: CVDocument, next: CVDocument)
    {
        this.outs.activeDocument.setValue(next);
    }

    protected onScopedComponents()
    {
        this.outs.changedDocuments.set();
    }
}

/** The data, with the template's setup features wherever the data's setup lacks them. */
function withTemplateSetup(data: IDocument, template: IDocument): IDocument
{
    const templateScene = template.scenes[template.scene ?? 0];
    const templateSetup = template.setups?.[templateScene.setup] ?? {};

    const sceneIndex = data.scene ?? 0;
    const scene = { ...data.scenes[sceneIndex] };
    const setups = (data.setups ?? []).slice();
    const setupIndex = isFinite(scene.setup) ? scene.setup : setups.length;

    // a copy: setup components may keep what they're given
    setups[setupIndex] = { ...JSON.parse(JSON.stringify(templateSetup)), ...setups[setupIndex] };
    scene.setup = setupIndex;

    const scenes = data.scenes.slice();
    scenes[sceneIndex] = scene;

    return { ...data, scenes, setups };
}
