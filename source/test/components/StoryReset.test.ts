import { expect } from "chai";

import CVActionsTask from "client/components/CVActionsTask";
import CVAnnotationView from "client/components/CVAnnotationView";
import CVModel2 from "client/components/CVModel2";
import CVNodeProvider from "client/components/CVNodeProvider";
import { ELightType } from "client/components/lights/CVLight";
import { IDocument } from "client/schema/document";
import NVNode from "client/nodes/NVNode";
import NodeTree from "client/ui/story/NodeTree";

import { activateTask, createDocumentData, createStory, IStory } from "../helpers/story";

describe("Story reset after editing a scene", function() {
    // Keep the environment map off across resets in the headless test renderer.
    function openStory(data: IDocument)
    {
        data.lights.find(light => light.type === "environment").enabled = false;
        return createStory(data);
    }

    function reset(story: IStory)
    {
        story.document.root.scene.restoreSavedState();
        story.document.setup.resetViewer();
        story.update();
        story.update();
    }

    it("keeps a new sun and restores the settings of a loaded light", function() {
        const story = openStory(createDocumentData([{ name: "Model" }]));
        const lights = story.document.root.transform.children.find(child => child.node.name === "Lights");
        const loaded = (lights.children[0].node as NVNode).light.ins.enabled;
        const enabled = loaded.value;
        const sun = NodeTree.createLightNode(lights.node as NVNode, ELightType.sun, "Sun");
        lights.addChild(sun.transform);
        story.update();
        loaded.setValue(!enabled);
        sun.transform.ins.rotation.setValue([10, 20, 30]);
        story.update();

        reset(story);
        reset(story);

        expect(loaded.value).to.equal(enabled);
        expect(story.document.setup.navigation.ins.lightsFollowCamera.value).to.be.false;
        expect(sun.transform.ins.rotation.value).to.deep.equal([10, 20, 30]);
        const saved = story.document.deflateDocument();
        expect(saved.lights.filter(light => light.type === "sun")).to.have.length(1);
        expect(saved.setups[0].navigation.lightsFollowCamera).to.be.false;
    });

    it("keeps only live actions and restores their initial enabled states", function() {
        const data = createDocumentData([{ name: "Model", meta: 0 }], [{ actions: [
            { id: "first", type: "PlayAnimation", trigger: "OnClick" },
            { id: "second", type: "PlayAnimation", trigger: "OnClick", enabled: false },
        ] }]);
        const story = openStory(data);
        const model = story.document.innerComponents.getArray(CVModel2)[0];
        story.document.setup.viewer.outs.sceneLoaded.set();
        story.system.getMainComponent(CVNodeProvider).activeNode = model.node;
        const task = activateTask(story, CVActionsTask);
        const actions = task.meta.actions;

        actions.get("second").enabled = true;
        task.ins.activeId.setValue("first");
        story.update();
        task.ins.delete.set();
        story.update();
        story.update();
        task.ins.create.set();
        story.update();
        story.update();
        const created = task.ins.activeId.value;
        expect(actions.get(created).enabled).to.be.true;

        reset(story);
        reset(story);

        expect(actions.ids).to.have.members(["second", created]);
        expect(actions.get("second").enabled).to.be.false;
        expect(actions.get(created).enabled).to.be.true;
    });

    it("does not replay a deleted action when an annotation transition ends", function() {
        const data = createDocumentData([{ name: "Model", meta: 0, annotations: [
            { id: "a", position: [0, 0, 0], direction: [0, 1, 0], scale: 1, viewId: "view" },
        ] }], [{ actions: [
            { id: "queued", type: "DisableAction", trigger: "OnAnnotation", annotationId: "a", actionTargetId: "target" },
            { id: "target", type: "PlayAnimation", trigger: "OnClick" },
        ] }]);
        const story = openStory(data);
        const setup = story.document.setup;
        const model = story.document.innerComponents.getArray(CVModel2)[0];
        setup.viewer.outs.sceneLoaded.set();
        story.system.getMainComponent(CVNodeProvider).activeNode = model.node;
        const task = activateTask(story, CVActionsTask);
        task.ins.activeId.setValue("queued");
        story.update();

        setup.viewer.ins.activeAnnotation.setValue("a", true);
        setup.viewer.emit({ type: "annotation-activate" });
        task.ins.delete.set();
        story.update();
        reset(story);
        setup.snapshots.outs.end.set();

        expect(task.meta.actions.ids).to.deep.equal(["target"]);
        expect(task.meta.actions.get("target").enabled).to.be.true;
    });

    it("does not recreate a deleted annotation targeted by an on-load action", function() {
        const data = createDocumentData([{ name: "Model", meta: 0, annotations: [
            { id: "a", position: [0, 0, 0], direction: [0, 1, 0], scale: 1 },
            { id: "b", position: [1, 0, 0], direction: [0, 1, 0], scale: 1 },
        ] }], [{ actions: [
            { id: "toggle", type: "ToggleAnnotation", trigger: "OnLoad", actionAnnoId: "a" },
        ] }]);
        const story = openStory(data);
        const model = story.document.innerComponents.getArray(CVModel2)[0];
        const view = model.getComponent(CVAnnotationView);
        view.removeAnnotation(view.getAnnotationById("a"));

        reset(story);

        expect(story.document.deflateDocument().models[0].annotations.map(a => a.id)).to.deep.equal(["b"]);
    });
});
