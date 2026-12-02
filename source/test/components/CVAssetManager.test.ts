import { expect } from "chai";

import System from "@ff/graph/System";
import CVAssetManager from "client/components/CVAssetManager";


describe("CVAssetManager", function(){
  let assetManager :CVAssetManager;

  beforeEach(function(){
    const system = new System();
    system.registry.add(CVAssetManager);
    assetManager = system.graph.createNode("Test").createComponent(CVAssetManager);
    assetManager.baseUrl = "http://example.com/scenes/church/";
  });

  describe("getRelativeAssetPath()", function(){
    it("resolves assets in the folder by name", function(){
      expect(assetManager.getRelativeAssetPath("articles/photo.jpg", "articles/")).to.equal("photo.jpg");
    });

    it("resolves assets below the folder", function(){
      expect(assetManager.getRelativeAssetPath("articles/images/photo.jpg", "articles/")).to.equal("images/photo.jpg");
    });

    it("goes up to assets outside the folder", function(){
      expect(assetManager.getRelativeAssetPath("scene-image.jpg", "articles/")).to.equal("../scene-image.jpg");
      expect(assetManager.getRelativeAssetPath("models/textures/map.jpg", "articles/fr/")).to.equal("../../models/textures/map.jpg");
    });

    it("takes asset URLs", function(){
      expect(assetManager.getRelativeAssetPath("http://example.com/scenes/church/scene-image.jpg", "articles/")).to.equal("../scene-image.jpg");
    });

    it("keeps assets from the scene's root folder", function(){
      expect(assetManager.getRelativeAssetPath("photo.jpg", "")).to.equal("photo.jpg");
    });

    it("keeps encoded names and queries", function(){
      expect(assetManager.getRelativeAssetPath("articles/m%C3%A9langeur%202.jpg?v=2", "articles/")).to.equal("m%C3%A9langeur%202.jpg?v=2");
    });

    it("keeps assets outside the scene absolute", function(){
      expect(assetManager.getRelativeAssetPath("https://example.org/photo.jpg", "articles/")).to.equal("https://example.org/photo.jpg");
      expect(assetManager.getRelativeAssetPath("/shared/photo.jpg", "articles/")).to.equal("http://example.com/shared/photo.jpg");
    });

    it("round-trips through the article's base path", function(){
      const base = assetManager.getAssetBasePath("articles/intro.html");
      const saved = assetManager.getRelativeAssetPath("scene-image.jpg", base);
      expect(new URL(base + saved, assetManager.baseUrl).href).to.equal("http://example.com/scenes/church/scene-image.jpg");
    });
  });
});
