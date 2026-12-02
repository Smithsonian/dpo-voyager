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

import Document from "@ff/core/Document";

import CVTask, { types } from "./CVTask";
import MultimediaTaskView from "../ui/story/MultimediaTaskView";

import { Node } from "@ff/graph/Component";
import CVDocument from "./CVDocument";
import CVAudioManager from "./CVAudioManager";
import CVVideoManager from "./CVVideoManager";
import CVModel2 from "./CVModel2";
import { IMediaClip, IVideoClip } from "client/schema/meta";
import Notification from "@ff/ui/Notification";

////////////////////////////////////////////////////////////////////////////////

export default class CVMultimediaTask extends CVTask
{
    static readonly typeName: string = "CVMultimediaTask";

    static readonly text: string = "Multimedia";
    static readonly icon: string = "audio";

    protected static readonly ins = {
        createAudio: types.Event("Audio.Create"),
        createVideo: types.Event("Video.Create"),
        delete: types.Event("Audio.Delete"),
        play: types.Event("Audio.Play"),
        stop: types.Event("Audio.Stop"),
        activeId: types.String("Audio.ActiveId", ""),
        title: types.String("Audio.Title", ""),
        filepath: types.String("Audio.Filepath", null),
        captionPath: types.String("Audio.CaptionPath", null),
        isNarration: types.Boolean("Audio.IsNarration", false),
        model: types.Option("Video.Model", ["No models"], 0),
    };

    protected static readonly outs = {
    };

    ins = this.addInputs<CVTask, typeof CVMultimediaTask.ins>(CVMultimediaTask.ins);
    outs = this.addOutputs<CVTask, typeof CVMultimediaTask.outs>(CVMultimediaTask.outs);

    audioManager: CVAudioManager = null;
    videoManager: CVVideoManager = null;
    protected _videoMode = false;
    private modelOptions: CVModel2[] = [];

    get hasVideoModels(): boolean {
        return this.modelOptions.length > 0;
    }

    constructor(node: Node, id: string)
    {
        super(node, id);
    }

    create()
    {
        super.create();
        this.startObserving();
    }

    dispose()
    {
        this.stopObserving();
        super.dispose();
    }

    createView()
    {
        return new MultimediaTaskView(this);
    }

    protected getActiveClip(id: string = this.ins.activeId.value): IMediaClip | null
    {
        return this.videoManager?.getVideoClip(id) || this.audioManager?.getAudioClip(id) || null;
    }

    private isVideoClip(clip: IMediaClip): clip is IVideoClip
    {
        return this.videoManager?.getVideoClip(clip.id) === clip;
    }

    update()
    {
        const { ins } = this;
        const clip = this.getActiveClip();
        const isVideo = clip ? this.isVideoClip(clip) : this._videoMode;
        const mediaManager = isVideo ? this.videoManager : this.audioManager;

        if(!mediaManager) {
            return false;
        }

        const languageManager = this.activeDocument.setup.language;
        const activeLanguage = languageManager.codeString();

        if (ins.createAudio.changed || ins.createVideo.changed) {
            const createVideo = ins.createVideo.changed;
            if (createVideo && !this.activeDocument.getVideoModels().length) {
                Notification.show("Add a model before creating a video clip.", "warning");
                return true;
            }
            const newId = Document.generateId();
            const newClip = {
                id: newId,
                name: `New ${createVideo ? "Video" : "Audio"} Element`,
                uris: {},
                captionUris: {},
                durations: {}
            };
            if (createVideo) {
                this.videoManager.addClip({ ...newClip, model: 0 });
            }
            else {
                this.audioManager.addClip(newClip);
            }
            this._videoMode = createVideo;
            ins.activeId.setValue(newId);
            return true;
        }

        if (ins.delete.changed) {
            mediaManager.removeClip(ins.activeId.value);
            return true;
        }
        if (ins.play.changed) {
            mediaManager.play(ins.activeId.value);
            return true;
        }
        if (ins.stop.changed) {
            mediaManager.stop();
            return true;
        }

        if (clip && this.isVideoClip(clip) && ins.model.changed) {
            const model = this.modelOptions[ins.model.value];
            if (model) {
                if (this.videoManager.isShowingClip(clip.id) && this.activeDocument.getVideoModel(clip) !== model) {
                    this.videoManager.stop();
                }
                this.activeDocument.setVideoModel(clip, model);
                this.videoManager.outs.updated.set();
            }
        }
        if (clip && (ins.title.changed || ins.filepath.changed || ins.captionPath.changed)) {
            clip.name = ins.title.value;
            clip.uris[activeLanguage] = ins.filepath.value;
            clip.captionUris[activeLanguage] = ins.captionPath.value;
            mediaManager[isVideo ? "updateVideoClip" : "updateAudioClip"](clip.id);
        }
        if (!isVideo && ins.isNarration.changed) {
            this.audioManager.narrationId = ins.isNarration.value ? clip.id : "";
        }

        return true;
    }

    protected onActiveDocument(previous: CVDocument, next: CVDocument)
    {
        super.onActiveDocument(previous, next);

        if (previous) {
            previous.innerGraph.components.off(CVModel2, this.onModelsChanged, this);
            previous.setup.video.outs.updated.off("value", this.onModelsChanged, this);
            this.modelOptions.forEach(model => model.node?.off("change", this.onModelsChanged, this));
            this.modelOptions = [];
            this.ins.activeId.off("value", this.onMediaChange, this);
            previous.setup.language.outs.activeLanguage.off("value", this.onDocumentLanguageChange, this);

            this.audioManager = null;
            this.videoManager = null;
        }
        if (next) {
            this.audioManager = next.setup.audio;
            this.videoManager = next.setup.video;

            this.ins.activeId.on("value", this.onMediaChange, this);
            next.setup.language.outs.activeLanguage.on("value", this.onDocumentLanguageChange, this);
            next.innerGraph.components.on(CVModel2, this.onModelsChanged, this);
            next.setup.video.outs.updated.on("value", this.onModelsChanged, this);
            this.refreshModelOptions();
        }
    }

    protected onMediaChange()
    {
        const ins = this.ins;
        const clip = this.getActiveClip(ins.activeId.value);
        const isVideo = clip ? this.isVideoClip(clip) : this._videoMode;
        this._videoMode = isVideo;
        const languageManager = this.activeDocument.setup.language;
        const activeLanguage = languageManager.codeString();

        ins.title.setValue(clip ? clip.name : "", true);
        ins.filepath.setValue(clip ? clip.uris[activeLanguage] : "", true);
        ins.captionPath.setValue(clip ? clip.captionUris[activeLanguage] : "", true);
        this.refreshModelOptions();
        if (!isVideo) {
            ins.isNarration.setValue(clip ? this.audioManager.narrationId === clip.id : false, true);
        }
        else {
            ins.isNarration.setValue(false, true);
        }
    }

    protected onDocumentLanguageChange()
    {
        this.onMediaChange();
    }

    private onModelsChanged()
    {
        this.refreshModelOptions();
    }

    private refreshModelOptions()
    {
        if (!this.activeDocument) {
            return;
        }
        this.modelOptions.forEach(model => model.node?.off("change", this.onModelsChanged, this));
        const registeredModels = this.activeDocument.innerGraph.components.getArray(CVModel2);
        this.modelOptions = this.activeDocument.getVideoModels().filter(model => registeredModels.includes(model));
        this.modelOptions.forEach(model => model.node.on("change", this.onModelsChanged, this));

        const clip = this.getActiveClip();
        const videoClip = clip && this.isVideoClip(clip) ? clip : null;
        const model = videoClip ? this.activeDocument.getVideoModel(videoClip) : null;
        const index = model ? this.modelOptions.indexOf(model) : -1;
        const names = this.modelOptions.map(option => option.node.displayName);
        if (videoClip && index < 0) {
            names.push("Missing model");
        }
        else if (!names.length) {
            names.push("No models");
        }
        this.ins.model.setOptions(names);
        this.ins.model.setValue(videoClip && index < 0 ? names.length - 1 : Math.max(index, 0), true);
        this.emit("update");
    }
}