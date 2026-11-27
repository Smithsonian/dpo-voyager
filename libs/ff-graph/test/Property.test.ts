/**
 * FF Typescript/React Foundation Library
 * Copyright 2019 Ralph Wiedemeier, Frame Factory GmbH
 *
 * License: MIT
 */

import { assert } from "chai";
import System from "@ff/graph/System";
import Property from "@ff/graph/Property";
import { createDayjsUtc, types } from "@ff/graph/propertyTypes";
import CTweenMachine from "@ff/graph/components/CTweenMachine";
import { IPulseContext } from "@ff/graph/components/CPulse";
import TestComponent from "./TestComponent";

////////////////////////////////////////////////////////////////////////////////

export default function() {
    suite("Property", function() {
        const system = new System();
        system.registry.add(TestComponent);

        const node = system.graph.createNode("Test");
        const comp0 = node.createComponent(TestComponent, "one");
        const comp1 = node.createComponent(TestComponent, "two");
        const comp2 = node.createComponent(TestComponent, "three");

        test("construction/path", function() {
            const ins = comp0.ins;
            assert.strictEqual(ins.num0.path, "Test.Number0");
            assert.strictEqual(ins.vec3.path, "Test.Vector3");
            assert.strictEqual(ins.obj0.path, "Test.Object0");
        });

        test("construction/preset", function() {
            const ins = comp0.ins;
            assert.strictEqual(ins.num0.value, 0);
            assert.strictEqual(ins.num1.value, 42);
            assert.deepStrictEqual(ins.vec2.value, [0, 0]);
            assert.deepStrictEqual(ins.vec3.value, [1, 2, 3]);
            assert.deepStrictEqual(ins.vec4.value, [1, 2, 3, 4]);
            assert.strictEqual(ins.bool0.value, false);
            assert.strictEqual(ins.bool1.value, true);
            assert.strictEqual(ins.str0.value, "");
            assert.strictEqual(ins.str1.value, "Hello");
            assert.strictEqual(ins.option0.value, 0);
            assert.strictEqual(ins.option1.value, 2);
            assert.strictEqual(ins.option2.value, 1);
            assert.strictEqual(ins.obj0.value, null);
        });

        test("construction/type", function() {
            const ins = comp0.ins;
            assert.strictEqual(ins.num0.type, "number");
            assert.strictEqual(ins.num1.type, "number");
            assert.strictEqual(ins.num1.elementCount, 1);
            assert.deepStrictEqual(ins.vec2.type, "number");
            assert.strictEqual(ins.vec2.elementCount, 2);
            assert.deepStrictEqual(ins.vec3.type, "number");
            assert.strictEqual(ins.vec3.elementCount, 3);
            assert.deepStrictEqual(ins.vec4.type, "number");
            assert.strictEqual(ins.vec4.elementCount, 4);
            assert.strictEqual(ins.bool0.type, "boolean");
            assert.strictEqual(ins.bool0.elementCount, 1);
            assert.strictEqual(ins.bool1.type, "boolean");
            assert.strictEqual(ins.str0.type, "string");
            assert.strictEqual(ins.str1.type, "string");
            assert.strictEqual(ins.str1.elementCount, 1);
            assert.strictEqual(ins.option0.type, "number", "enum0");
            assert.strictEqual(ins.option1.type, "number", "enum1");
            assert.strictEqual(ins.option2.type, "number", "enum2");
            assert.strictEqual(ins.obj0.type, "object");
        });

        test("construction/enum", function() {
            const ins = comp0.ins;
            assert.deepStrictEqual(ins.option0.schema.options, [ "one", "two", "three" ]);
            assert.deepStrictEqual(ins.option2.schema.options, [ "seven", "eight", "nine" ]);
        });

        test("cloneValue/datetime preserves wall-clock time", function() {
            const datetime = createDayjsUtc("2026-11-09T12:30:45").utcOffset(120);
            const property = new Property("Test.DateTime", types.DateTime("Test.DateTime", { preset: datetime }).schema);
            assert.strictEqual(property.cloneValue(), "2026-11-09T14:30:45");
            assert.strictEqual(property.value, datetime);
        });

        test("datetime snapshot restores a Day.js wall-clock value", function() {
            system.registry.add(CTweenMachine);
            const machine = node.createComponent(CTweenMachine, "machine");
            const datetime = createDayjsUtc("2026-03-08T02:30:45");
            const property = new Property("Test.DateTime", types.DateTime("Test.DateTime", { preset: datetime }).schema);
            machine.addTargetProperty(property);

            machine.ins.id.setValue("snapshot");
            machine.ins.store.set();
            machine.update({} as IPulseContext);
            const state = JSON.parse(JSON.stringify(machine.getState("snapshot")));
            assert.strictEqual(state.values[0], "2026-03-08T02:30:45");

            machine.stateFromJSON({ states: [state] });
            property.setValue(createDayjsUtc("2026-03-09T12:00:00"));
            machine.ins.recall.set();
            machine.update({} as IPulseContext);
            assert.isTrue(property.value.isUTC());
            assert.strictEqual(property.value.format("YYYY-MM-DDTHH:mm:ss"), "2026-03-08T02:30:45");

            state.values[0] = "2026-11-09T14:30:00Z";
            machine.stateFromJSON({ states: [state] });
            machine.ins.recall.set();
            machine.update({} as IPulseContext);
            assert.strictEqual(property.value.format("YYYY-MM-DDTHH:mm:ss"), "2026-11-09T14:30:00");
        });

        test("copyValues", function() {
            const ins = node.createComponent(TestComponent, "copy").ins;
            const vec3 = [ 7, 8, 9 ];
            ins.copyValues({ num1: 0, bool1: false, vec3 });
            assert.strictEqual(ins.num1.value, 0);
            assert.strictEqual(ins.bool1.value, false);
            assert.deepStrictEqual(ins.vec3.value, [ 7, 8, 9 ]);
            assert.notStrictEqual(ins.vec3.value, vec3, "arrays are copied");

            // undefined and null reset to the preset
            ins.copyValues({ num1: undefined, bool1: null, vec3: undefined });
            assert.strictEqual(ins.num1.value, 42);
            assert.strictEqual(ins.bool1.value, true);
            assert.deepStrictEqual(ins.vec3.value, [ 1, 2, 3 ]);
            assert.notStrictEqual(ins.vec3.value, ins.vec3.schema.preset, "presets are copied");
        });

        test("setPreset", function() {
            const ins = node.createComponent(TestComponent, "preset").ins;
            const other = node.createComponent(TestComponent, "other").ins;
            ins.num1.setPreset(7);
            assert.strictEqual(ins.num1.value, 7);
            assert.isTrue(ins.num1.isDefault());
            ins.num1.setValue(8);
            ins.num1.reset();
            assert.strictEqual(ins.num1.value, 7);

            // the template's schema is shared, other instances keep their preset
            assert.strictEqual(other.num1.schema.preset, 42);
            assert.strictEqual(other.num1.value, 42);
        });

        test("linking/simple", function() {
            assert.isTrue(comp0.outs.num0.canLinkTo(comp1.ins.num0));
            comp0.outs.num0.linkTo(comp1.ins.num0);
            comp0.outs.num0.setValue(13);
            assert.strictEqual(comp1.ins.num0.value, 13);

            assert.isTrue(comp0.outs.vec3.canLinkTo(comp1.ins.vec3));
            comp0.outs.vec3.linkTo(comp1.ins.vec3);
            comp0.outs.vec3.value = [ 21, 22, 23 ];
            comp0.outs.vec3.set();
            assert.deepStrictEqual(comp1.ins.vec3.value, [ 21, 22, 23 ]);

            assert.isTrue(comp0.outs.str1.canLinkTo(comp1.ins.str0));
            assert.strictEqual(comp0.outs.str1.value, "Hello");
            assert.strictEqual(comp1.ins.str0.value, "");
            comp0.outs.str1.linkTo(comp1.ins.str0);
            assert.strictEqual(comp1.ins.str0.value, "Hello");
            comp0.outs.str1.setValue("World");
            assert.strictEqual(comp1.ins.str0.value, "World");

            comp0.unlinkAllProperties();
            comp1.unlinkAllProperties();
        });

        test("linking/conversion", function() {
            assert.isTrue(comp0.outs.strVec2.canLinkTo(comp1.ins.vec2));
            comp0.outs.strVec2.linkTo(comp1.ins.vec2);
            comp0.outs.strVec2.setValue([ "11.1", "22.2" ]);
            assert.deepStrictEqual(comp1.ins.vec2.value, [ 11.1, 22.2 ]);
        });

        test("linking/elements", function() {
            assert.isTrue(comp0.outs.vec4.canLinkTo(comp1.ins.num0, 1, undefined));
            comp0.outs.vec4.linkTo(comp1.ins.num0, 1, undefined);
            comp1.ins.num0.value = 121;
            assert.strictEqual(comp1.ins.num0.value, 121);
            comp0.outs.vec4.setValue([ 123, 234, 345, 456 ]);
            assert.strictEqual(comp1.ins.num0.value, 234);

            assert.deepStrictEqual(comp1.ins.vec4.value, [ 1, 2, 3, 4 ]);
            assert.isTrue(comp0.outs.num0.canLinkTo(comp1.ins.vec4, undefined, 2));
            comp0.outs.num0.linkTo(comp1.ins.vec4, undefined, 2);
            assert.deepStrictEqual(comp1.ins.vec4.value, [ 1, 2, 13, 4 ]);
            comp0.outs.num0.value = 789;
            comp0.outs.num0.set();
            assert.deepStrictEqual(comp1.ins.vec4.value, [ 1, 2, 789, 4 ]);
        });

        test("linking/sort", function() {
            const system = new System();
            system.registry.add(TestComponent);

            const node = system.graph.createNode("Test");
            const comps = new Array(10).fill(null).map(el => {
                return node.createComponent(TestComponent);
            });
            const indices = [ 5, 7, 1, 0, 6, 9, 4, 8, 2, 3 ];
            for (let i = 1; i < indices.length; ++i) {
                const c0 = comps[indices[i - 1]];
                const c1 = comps[indices[i]];
                c0.outs.num0.linkTo(c1.ins.num0);
            }
            system.graph.sort();
            const sorted = system.graph["_sortedList"];
            assert.equal(sorted.length, comps.length, "arrays have same length");
            for (let i = 0; i < comps.length; ++i) {
                assert.equal(comps[indices[i]], sorted[i], "correct sort order");
            }
        });
    });
};
