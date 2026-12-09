import { expect } from "chai";

import System from "@ff/graph/System";
import { IPulseContext } from "@ff/graph/components/CPulse";
import { EEasingCurve, IDeltaState } from "@ff/graph/components/CTweenMachine";

import CVSnapshots from "client/components/CVSnapshots";
import CVActionManager from "client/components/CVActionManager";
import CVMeta from "client/components/CVMeta";
import StatePanel from "client/ui/story/StatePanel";
import { IAction } from "client/schema/meta";

const context = { secondsElapsed: 0 } as IPulseContext;

function snapshots()
{
    const node = new System().graph.createNode("State change actions");
    const machine = new CVSnapshots(node, "snapshots");
    const delta: IDeltaState = { id: "delta", title: "State", paths: [], values: [],
        duration: 1, curve: EEasingCurve.Linear, threshold: 0.5 };
    machine.setState(delta);
    machine.deltaStates.push(delta);
    machine.resetChanged();
    return { node, machine };
}

function action(id: string, stateId?: string, type = "StateChange"): IAction
{
    return { id, name: id, type, trigger: "OnClick", stateId, enabled: true } as IAction;
}

describe("State change actions", function() {
    describe("CVSnapshots", function() {
        it("ignores a state change to a missing state", function() {
            const { machine } = snapshots();
            machine.addIns.deltaID.setValue("missing");
            machine.addIns.activateDelta.set();

            expect(() => machine.update(context)).not.to.throw();
            expect(machine.ins.id.value).not.to.equal("missing");
            expect(machine.ins.tween.changed).to.be.false;
        });
    });

    describe("CVActionManager", function() {
        const playAction = (CVActionManager.prototype as any).playAction;

        function manager(machine: CVSnapshots)
        {
            return { setup: { snapshots: machine, tours: { ins: { enabled: { value: false } } } },
                outs: { fired: { set() {} } }, _actions: [] };
        }

        [ ["no state chosen", undefined], ["a deleted state", "deleted"] ].forEach(([ title, stateId ]) => {
            it(`does not play a state change action with ${title}`, function() {
                const { machine } = snapshots();
                playAction.call(manager(machine), null, action("action", stateId));
                expect(machine.addIns.activateDelta.changed).to.be.false;
            });
        });

        it("plays a state change action with an existing state", function() {
            const { machine } = snapshots();
            playAction.call(manager(machine), null, action("action", "delta"));
            expect(machine.addIns.deltaID.value).to.equal("delta");
            expect(machine.addIns.activateDelta.changed).to.be.true;
        });

        it("refreshes its actions when a meta's actions change", function() {
            const meta = new CVMeta(new System().graph.createNode("model"), "meta");
            let refreshed = 0;
            const fake = { refreshActions: () => refreshed++ };
            const onMetaComponent = (CVActionManager.prototype as any).onMetaComponent;

            onMetaComponent.call(fake, { add: true, remove: false, object: meta });
            meta.actions.items = [ action("a1", "delta") ];
            meta.actions.remove("a1");
            // adding the meta needs no refresh: it has no actions yet
            expect(refreshed).to.equal(2);

            onMetaComponent.call(fake, { add: false, remove: true, object: meta });
            meta.actions.items = [ action("a2", "delta") ];
            expect(refreshed).to.equal(3);
        });
    });

    describe("StatePanel", function() {
        it("finds the state change actions of a state", function() {
            const system = new System();
            system.registry.add(CVMeta);
            const metas = [ "a", "b" ].map(name => system.graph.createNode(name).createComponent(CVMeta));
            metas[0].actions.items = [ action("a1", "delta"), action("a2", "other"), action("a3", "delta", "PlayAnimation") ];
            metas[1].actions.items = [ action("b1", "delta") ];

            const found = (StatePanel.prototype as any).getStateActions.call({ system }, "delta");
            expect(found.map(({ meta, action }) => [ meta, action.id ])).to.have.deep.members([
                [ metas[0], "a1" ], [ metas[1], "b1" ] ]);
        });
    });
});
