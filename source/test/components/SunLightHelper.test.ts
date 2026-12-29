import { expect } from "chai";
import { DirectionalLight, Group, InterleavedBufferAttribute, MeshBasicMaterial, Vector3 } from "three";

import SunLightHelper from "@ff/three/lights/SunLightHelper";

class TestSunLightHelper extends SunLightHelper {
    get start() {
        return this.target.geometry.getAttribute("instanceStart") as InterleavedBufferAttribute;
    }

    get end() {
        return this.target.geometry.getAttribute("instanceEnd");
    }

    get color() {
        return (this.sun.material as MeshBasicMaterial).color;
    }
}

describe("SunLightHelper", function() {
    let lights: Group;
    let light: DirectionalLight;
    let helper: TestSunLightHelper;

    beforeEach(function() {
        lights = new Group();
        light = new DirectionalLight(0xffffff, 2);
        light.position.set(3, 4, 0);
        lights.add(light);
        helper = new TestSunLightHelper(light);
        light.add(helper);
        helper.update();
    });

    afterEach(function() {
        helper.dispose();
    });

    it("tracks a rotating lights group at constant intensity", function() {
        const start = () => new Vector3().fromBufferAttribute(helper.start, 0);
        expect(start().toArray()).to.deep.equal([3, 4, 0]);
        const version = helper.start.data.version;

        lights.rotation.y = Math.PI;
        helper.update();

        expect(start().distanceTo(new Vector3(-3, 4, 0))).to.be.lessThan(1e-6);
        expect(helper.start.data.version).to.be.greaterThan(version);
        expect(new Vector3().fromBufferAttribute(helper.end, 0).toArray()).to.deep.equal([0, 0, 0]);
    });

    it("updates the marker color without rewriting a stationary line at zero intensity", function() {
        light.intensity = 0;
        lights.rotation.y = Math.PI / 3;
        helper.update();
        expect(helper.start.getX(0)).to.be.closeTo(1.5, 1e-6);
        const version = helper.start.data.version;

        light.color.set(0xff8800);
        helper.update();

        expect(helper.color.equals(light.color)).to.equal(true);
        expect(helper.start.data.version).to.equal(version);
    });
});
