import { expect } from "chai";

import System from "@ff/graph/System";
import CameraController from "@ff/three/CameraController";
import UniversalCamera from "@ff/three/UniversalCamera";

import CVOrbitNavigation from "client/components/CVOrbitNavigation";
import { ENavigationType } from "client/schema/setup";

function fixture(mode: ENavigationType)
{
    const node = new System().graph.createNode("Navigation");
    const navigation = new CVOrbitNavigation(node, "navigation");
    (navigation as any)._scene = { activeCameraComponent: null };
    const controller = (navigation as any)._controller as CameraController;
    controller.camera = new UniversalCamera();
    controller.boundsRadius = 25;
    controller.setViewportSize(200, 120);
    navigation.ins.mode.setValue(mode);
    navigation.ins.orbit.setValue([0, 0, 0]);
    navigation.ins.offset.setValue([0, 0, 10]);
    navigation.ins.autoZoom.setValue(false);
    navigation.update();
    navigation.resetChanged();
    return { navigation, controller };
}

describe("Navigation movement factor", function() {
    for (const mode of [ENavigationType.Fly, ENavigationType.Walk]) {
        it(`scales ${ENavigationType[mode]} translation without changing rotation`, function() {
            const { navigation, controller } = fixture(mode);
            controller.onTrigger({ type: "wheel", wheel: -1 } as any);
            controller.update();
            expect(controller.offset.z).to.equal(9);

            navigation.ins.movementFactor.setValue(0.1);
            navigation.update();
            controller.onTrigger({ type: "wheel", wheel: -1 } as any);
            controller.update();
            controller.onKeypress({ key: "ArrowRight", shiftKey: true } as any);
            controller.update();
            expect(controller.offset.z).to.be.closeTo(8.9, 1e-9);
            expect(controller.offset.x).to.be.closeTo(-0.1, 1e-9);

            controller.onKeypress({ key: "ArrowRight" } as any);
            controller.update();
            expect(controller.orbit.y).to.equal(-11);
        });
    }

    it("leaves Orbit zoom unchanged", function() {
        const { navigation, controller } = fixture(ENavigationType.Orbit);
        navigation.ins.movementFactor.setValue(0.1);
        navigation.update();
        controller.onTrigger({ type: "wheel", wheel: -1 } as any);
        controller.update();
        expect(controller.offset.z).to.be.closeTo(9.3, 1e-9);
    });

    it("round-trips a custom factor and resets it for documents without one", function() {
        const { navigation, controller } = fixture(ENavigationType.Fly);
        const original = navigation.toData();
        expect(original).not.to.have.property("movementFactor");
        navigation.fromData({ ...original, movementFactor: 2 });
        navigation.update();
        expect(navigation.toData().movementFactor).to.equal(2);
        expect(controller.movementFactor).to.equal(2);
        navigation.fromData(original);
        navigation.update();
        expect(controller.movementFactor).to.equal(1);
    });

    it("rejects invalid factors from the settings field", function() {
        const { navigation, controller } = fixture(ENavigationType.Walk);
        for (const value of [0, -1, NaN, Infinity]) {
            navigation.ins.movementFactor.setValue(value);
            navigation.update();
            expect(navigation.ins.movementFactor.value).to.equal(1);
            expect(controller.movementFactor).to.equal(1);
        }
    });
});
