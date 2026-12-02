/// <reference types="mocha" />

import { expect } from "chai";
import { BoxGeometry, Mesh, MeshStandardMaterial } from "three";
import Ajv from "ajv";

import Notification from "@ff/ui/Notification";
import CVAssetReader from "client/components/CVAssetReader";
import CVModel2 from "client/components/CVModel2";
import CVMultimediaTask from "client/components/CVMultimediaTask";
import CVNodeProvider from "client/components/CVNodeProvider";
import { IAction } from "client/schema/meta";
import metaSchema from "client/schema/json/meta.schema.json";
import { activateTask, createDocumentData, createStory } from "../helpers/story";

describe("Multimedia model selection", function() {
    it("disposes a model without accessing the renderer", function() {
        const story = createStory(createDocumentData([{ name: "Screen" }]));
        const model = story.document.innerComponents.getArray(CVModel2)[0];
        Object.defineProperty(model, "renderer", { get() { throw new Error("Renderer unavailable"); } });

        expect(() => model.dispose()).not.to.throw();
    });

    it("saves a selected model and restores the selection after reopening", function() {
        const data = createDocumentData([{ name: "Screen" }, { name: "Room" }]);
        data.models.forEach(model => model.boundingBox = { min: [-1, -1, -1], max: [1, 1, 1] });
        const story = createStory(data);
        const task = activateTask(story, CVMultimediaTask);
        task.ins.createVideo.set();
        story.update();
        const id = task.ins.activeId.value;
        expect(task.ins.model.getOptionText()).to.equal("Screen");
        const defaultDocument = story.document.deflateDocument();
        expect(defaultDocument.metas[defaultDocument.scenes[0].meta].video[0].model).to.equal(0);
        const index = task.ins.model.schema.options.indexOf("Room");
        expect(index).to.be.greaterThan(0);
        task.ins.model.setValue(index);
        task.ins.title.setValue("Room video");
        story.update();

        const saved = story.document.deflateDocument();
        const clip = saved.metas[saved.scenes[0].meta].video.find(video => video.id === id);
        expect(clip.model).to.equal(saved.nodes.find(node => node.name === "Room").model);

        const reopened = createStory(saved);
        const reopenedTask = activateTask(reopened, CVMultimediaTask);
        reopenedTask.ins.activeId.setValue(id);
        reopened.update();
        expect(reopenedTask.ins.model.getOptionText()).to.equal("Room");
    });

    describe("Assigned video playback", function() {
        function fixture(model = 0)
        {
            const data = createDocumentData(
                [{ name: "Screen" }, { name: "Room" }],
                [{ video: [{ id: "video", name: "Video", uris: { EN: "video.mp4" }, model }] }],
                0,
            );
            const story = createStory(data);
            const models = story.document.innerComponents.getArray(CVModel2);
            const screen = models.find(item => item.node.name === "Screen");
            const room = models.find(item => item.node.name === "Room");
            const screenMaterial = new MeshStandardMaterial({ color: 0xff0000 });
            const roomMaterial = new MeshStandardMaterial();
            screen.object3D.add(new Mesh(new BoxGeometry(), screenMaterial));
            room.object3D.add(new Mesh(new BoxGeometry(), roomMaterial));
            models.forEach(item => Object.defineProperty(item, "renderer", { value: { forceRender() {} } }));

            const video = story.document.setup.video;
            video.setupVideo();
            const player: HTMLVideoElement = (video as any).player;
            let pauses = 0;
            player.play = () => Promise.resolve();
            player.pause = () => { pauses++; };
            Object.defineProperty(player, "seekable", { value: { length: 1 } });
            return { story, screen, room, screenMaterial, roomMaterial, video, player, getPauses: () => pauses };
        }

        it("uses the clip's model instead of the selected navigator model and shares playback controls", async function() {
            const { story, room, screenMaterial, roomMaterial, video, player, getPauses } = fixture();
            story.system.getMainComponent(CVNodeProvider).activeNode = room.node;
            const task = activateTask(story, CVMultimediaTask);
            task.ins.activeId.setValue("video");
            story.update();
            task.ins.play.set();
            story.update();
            await Promise.resolve();

            expect(screenMaterial.map?.image).to.equal(player);
            expect(roomMaterial.map).to.equal(null);
            video.setTimeElapsed(2);
            expect(player.currentTime).to.equal(2);
            video.pause();
            expect(getPauses()).to.be.greaterThan(0);
            expect(screenMaterial.map?.image).to.equal(player);
            video.stop();
            expect(screenMaterial.map).to.equal(null);
            expect(screenMaterial.color.getHex()).to.equal(0xff0000);
        });

        it("uses the assigned model for video actions as well", async function() {
            const { story, room, screenMaterial, roomMaterial, video, player, getPauses } = fixture();
            const action: IAction = {
                id: "action", name: "Action", type: "PlayVideo", trigger: "OnClick",
                videoId: "video", videoLoop: true, videoMuted: true, enabled: true,
            };
            const actions = story.document.setup.actions;
            (actions as any).playAction(room, action);
            await Promise.resolve();
            expect(screenMaterial.map?.image).to.equal(player);
            expect(roomMaterial.map).to.equal(null);
            expect(player.loop).to.equal(true);
            expect(player.muted).to.equal(true);
            (actions as any).playAction(room, action);
            expect(getPauses()).to.be.greaterThan(0);
            video.stop();
        });

        it("stops a pending playback when the assigned model changes", async function() {
            const { story, screenMaterial, roomMaterial, video, player } = fixture();
            let finishPlay: () => void;
            player.play = () => new Promise<void>(resolve => { finishPlay = resolve; });
            const task = activateTask(story, CVMultimediaTask);
            task.ins.activeId.setValue("video");
            story.update();
            task.ins.play.set();
            story.update();
            expect(screenMaterial.map?.image).to.equal(player);

            task.ins.model.setValue(task.ins.model.schema.options.indexOf("Room"));
            story.update();
            expect(screenMaterial.map).to.equal(null);
            expect(roomMaterial.map).to.equal(null);
            finishPlay();
            await Promise.resolve();
            expect(video.outs.isPlaying.value).to.equal(false);
        });

        it("warns rather than falling back to the navigator model when an assignment is missing", function() {
            const { story, room, screenMaterial, roomMaterial, video } = fixture(9);
            story.system.getMainComponent(CVNodeProvider).activeNode = room.node;
            const task = activateTask(story, CVMultimediaTask);
            task.ins.activeId.setValue("video");
            story.update();
            const show = Notification.show;
            let message = "";
            Notification.show = ((text: string) => { message = text; }) as typeof Notification.show;
            try {
                task.ins.play.set();
                story.update();
                expect(message).to.contain("assigned model is missing");
                expect(screenMaterial.map).to.equal(null);
                expect(roomMaterial.map).to.equal(null);
                expect(video.outs.isPlaying.value).to.equal(false);
            }
            finally {
                Notification.show = show;
            }
        });
    });

    it("shows model selection for video clips, but not audio clips", async function() {
        const story = createStory(createDocumentData([{ name: "Screen" }]));
        const task = activateTask(story, CVMultimediaTask);
        const view = task.createView();
        document.body.appendChild(view);
        try {
            task.ins.createVideo.set();
            story.update();
            await view.updateComplete;
            const modelField = () => Array.from(view.querySelectorAll("sv-property-view"))
                .find(field => (field as any).property === task.ins.model);
            expect(modelField()).to.exist;

            task.ins.createAudio.set();
            story.update();
            await view.updateComplete;
            expect(modelField()).to.equal(undefined);
            const audio = task.audioManager.getAudioClip(task.ins.activeId.value);
            task.ins.model.setValue(1);
            story.update();
            expect(audio).not.to.have.property("model");
        }
        finally {
            view.remove();
        }
    });

    it("resolves loaded model indices and rewrites them when model ordering changes", function() {
        const data = createDocumentData(
            [{ name: "Screen" }, { name: "Room" }],
            [{ video: [{ id: "video", name: "Video", uris: {}, model: 0 }] }],
            0,
        );
        const nodes = data.scenes[0].nodes;
        const screenIndex = nodes.findIndex(index => data.nodes[index].name === "Screen");
        const roomIndex = nodes.findIndex(index => data.nodes[index].name === "Room");
        [nodes[screenIndex], nodes[roomIndex]] = [nodes[roomIndex], nodes[screenIndex]];

        const story = createStory(data);
        const task = activateTask(story, CVMultimediaTask);
        task.ins.activeId.setValue("video");
        story.update();
        expect(task.ins.model.getOptionText()).to.equal("Screen");
        const saved = story.document.deflateDocument();
        const clip = saved.metas[saved.scenes[0].meta].video[0];
        expect(clip.model).to.equal(saved.nodes.find(node => node.name === "Screen").model);
        expect(clip.model).to.equal(1);
    });

    it("defaults new videos to index 0 in the serialized model order", function() {
        const data = createDocumentData([{ name: "Screen" }, { name: "Room" }]);
        const nodes = data.scenes[0].nodes;
        const screenIndex = nodes.findIndex(index => data.nodes[index].name === "Screen");
        const roomIndex = nodes.findIndex(index => data.nodes[index].name === "Room");
        [nodes[screenIndex], nodes[roomIndex]] = [nodes[roomIndex], nodes[screenIndex]];
        const story = createStory(data);
        const task = activateTask(story, CVMultimediaTask);
        task.ins.createVideo.set();
        story.update();
        expect(task.ins.model.getOptionText()).to.equal("Room");
        const saved = story.document.deflateDocument();
        expect(saved.metas[saved.scenes[0].meta].video[0].model).to.equal(0);
        expect(saved.nodes.find(node => node.name === "Room").model).to.equal(0);
    });

    it("requires replacing an unavailable model before saving", function() {
        const data = createDocumentData(
            [{ name: "Screen" }],
            [{ video: [{ id: "video", name: "Video", uris: {}, model: 9 }] }],
            0,
        );
        const story = createStory(data);
        const task = activateTask(story, CVMultimediaTask);
        task.ins.activeId.setValue("video");
        story.update();
        expect(task.ins.model.getOptionText()).to.equal("Missing model");
        expect(() => story.document.deflateDocument()).to.throw("assigned model is missing");
        task.ins.model.setValue(0);
        story.update();
        const saved = story.document.deflateDocument();
        expect(saved.metas[saved.scenes[0].meta].video[0].model).to.equal(0);
    });

    it("requires a model index in the video schema", function() {
        const validate = new Ajv().compile(metaSchema);
        const clip = { id: "video", uris: {} };
        expect(validate({ video: [clip] })).to.equal(false);
        expect(validate({ video: [{ ...clip, model: 0 }] })).to.equal(true);
        expect(validate({ video: [{ ...clip, model: -1 }] })).to.equal(false);
    });

    it("prevents creating a video when the scene has no model", function() {
        const data = createDocumentData([]);
        delete data.models;
        const story = createStory(data);
        const task = activateTask(story, CVMultimediaTask);
        expect(task.hasVideoModels).to.equal(false);
        const show = Notification.show;
        let warning = "";
        Notification.show = ((text: string) => { warning = text; }) as typeof Notification.show;
        try {
            task.ins.createVideo.set();
            story.update();
            expect(task.videoManager.getVideoList()).to.be.empty;
            expect(warning).to.contain("Add a model");
        }
        finally {
            Notification.show = show;
        }
    });

    it("enables Stop after the first Play, even before the clip's duration has loaded", async function() {
        const data = createDocumentData(
            [{ name: "Screen" }],
            [{
                audio: [{ id: "a", name: "A", uris: { EN: "a.mp3" }, captionUris: {}, durations: {} }],
                video: [{ id: "v", name: "V", uris: { EN: "v.mp4" }, captionUris: {}, durations: {}, model: 0 }],
            }],
            0,
        );
        const getAudio = CVAssetReader.prototype.getAudio;
        CVAssetReader.prototype.getAudio = () => new Promise(() => {});
        try {
            const story = createStory(data);
            const task = activateTask(story, CVMultimediaTask);
            const view: any = task.createView();
            document.body.appendChild(view);
            const stopDisabled = () => Array.from(view.querySelectorAll("ff-button"))
                .find((button: Element) => button.getAttribute("text") === "Stop").hasAttribute("disabled");

            const { audio, video } = story.document.setup;
            for (const [id, manager] of [["a", audio], ["v", video]] as const) {
                task.ins.activeId.setValue(id);
                story.update();
                (manager as any).setupAudio?.();
                (manager as any).setupVideo?.();
                const player: HTMLMediaElement = (manager as any).player;
                player.play = () => Promise.resolve();
                Object.defineProperty(player, "seekable", { value: { length: 1 }, configurable: true });
                task.ins.play.set();
                story.update();
                await new Promise(resolve => setTimeout(resolve, 0));
                await view.updateComplete;
                expect(stopDisabled(), id).to.equal(false);
            }
        }
        finally {
            CVAssetReader.prototype.getAudio = getAudio;
        }
    });
});
