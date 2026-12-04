import { expect } from "chai";

import { EEasingCurve, IDeltaState } from "@ff/graph/components/CTweenMachine";

import CVActionsTask from "client/components/CVActionsTask";
import CVModel2 from "client/components/CVModel2";
import CVNodeProvider from "client/components/CVNodeProvider";

import { activateTask, createDocumentData, createStory, IStory } from "../helpers/story";

describe("State change actions in a story", function() {
    let story: IStory;
    let model: CVModel2;

    beforeEach(function() {
        const actions = [
            { id: "unset", type: "StateChange", trigger: "OnClick" },
            { id: "set", type: "StateChange", trigger: "OnClick", stateId: "delta" },
        ];
        story = createStory(createDocumentData([ { name: "Model A", meta: 0 } ], [ { actions } ]));
        model = story.document.innerComponents.getArray(CVModel2)[0];

        const delta: IDeltaState = { id: "delta", title: "State", paths: [], values: [],
            duration: 1, curve: EEasingCurve.Linear, threshold: 0.5 };
        const snapshots = story.document.setup.snapshots;
        snapshots.setState(delta);
        snapshots.deltaStates.push(delta);
    });

    it("firing a state change action without a state doesn't throw", function() {
        const manager = story.document.setup.actions;
        (manager as any).playAction(model, model.node.meta.actions.get("unset"));
        expect(() => story.update()).not.to.throw();
    });

    it("an action removed from its meta leaves the action manager and the Actions task", function() {
        const task = activateTask(story, CVActionsTask);
        story.system.getMainComponent(CVNodeProvider).activeNode = model.node;
        story.update();
        task.ins.activeId.setValue("set");
        story.update();

        const manager = story.document.setup.actions;
        const managed = () => (manager as any)._actions.map(entry => entry.action.id);
        expect(managed()).to.include("set");

        model.node.meta.actions.remove("set");
        story.update();

        expect(managed()).not.to.include("set");
        expect(task.ins.activeId.value).to.equal("");
    });
});
