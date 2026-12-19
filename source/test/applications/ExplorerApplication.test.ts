import "client/applications/coreTypes";
import { expect } from "chai";

import ExplorerApplication from "client/applications/ExplorerApplication";
import CVDocumentProvider from "client/components/CVDocumentProvider";
import { ELanguageType } from "client/schema/common";

import { createDocumentData, createStory, IStory } from "../helpers/story";


describe("ExplorerApplication API", function(){
  let story: IStory;
  let app: ExplorerApplication;

  beforeEach(function(){
    story = createStory(createDocumentData([{ name: "Model" }]));
    // the API functions on the system, without the explorer's UI or loading
    app = Object.create(ExplorerApplication.prototype);
    Object.assign(app, { system: story.system });
    Object.defineProperty(app, "analytics", { value: { sendProperty() {} } });
  });

  it("acts on the active document", function(){
    app.setAnnotationsEnabled(true);
    app.setLanguage("EN");
    const setup = story.document.setup;
    expect(setup.viewer.ins.annotationsVisible.value).to.be.true;
    expect(setup.language.ins.activeLanguage.value).to.equal(ELanguageType.EN);
    expect(app.getCameraOrbit()).to.have.length(2);
  });

  it("throws a clear error before there is a document", function(){
    // as the explorer starts, before its document is open
    story.system.getMainComponent(CVDocumentProvider).activeComponent = null;

    const calls: Array<() => unknown> = [
      () => app.toggleAnnotations(),
      () => app.setLanguage("EN"),
      () => app.setCameraOrbit("10", "20"),
      () => app.getCameraOrbit(),
      () => app.getLanguages(),
      () => app.getAnnotations(),
    ];
    calls.forEach(call => expect(call).to.throw(/no document is open yet/));
  });
});
