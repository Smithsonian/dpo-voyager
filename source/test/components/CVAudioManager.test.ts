import { expect } from "chai";

import System from "@ff/graph/System";
import CVAssetManager from "client/components/CVAssetManager";
import CVAudioManager from "client/components/CVAudioManager";
import CVLanguageManager from "client/components/CVLanguageManager";
import { IAudioClip } from "client/schema/meta";


describe("CVAudioManager", function(){
  let audio: CVAudioManager;

  const clip = (): IAudioClip => ({
    id: "clip", name: "Clip", uris: { EN: "clip.mp3" }, captionUris: {}, durations: {},
  });

  beforeEach(function(){
    const system = new System();
    system.registry.add([ CVAssetManager, CVLanguageManager, CVAudioManager ]);
    system.graph.createNode("Main").createComponent(CVAssetManager);
    const node = system.graph.createNode("Scene");
    node.createComponent(CVLanguageManager);
    audio = node.createComponent(CVAudioManager);
    audio.addAudioClip(clip());
  });

  afterEach(function(){
    document.body.replaceChildren();
  });

  describe("dispose()", function(){
    it("drops its references to the audio views", function(){
      audio.getPlayerById("clip");
      audio.dispose();
      expect(audio["audioViews"]).to.deep.equal({});
    });

    it("leaves a view still in the page able to render", async function(){
      const view = audio.getPlayerById("clip");
      document.body.append(view);
      await view.updateComplete;

      audio.dispose();
      view.requestUpdate();
      await view.updateComplete;
      expect(view.querySelector(".sv-timer").textContent).to.equal("00:00/--:--");
    });
  });

  describe("removeAudioClip()", function(){
    it("drops the clip's view", function(){
      audio.getPlayerById("clip");
      audio.removeAudioClip("clip");
      expect(audio["audioViews"]).to.not.have.property("clip");
    });
  });
});
