import { expect } from "chai";

import { createDocumentData, createStory } from "../helpers/story";


describe("CVViewer annotation text size", function() {
    const size = (root: HTMLElement) => root.style.getPropertyValue("--sv-annotation-font-size");

    it("changes only the current viewer and leaves scene and tour data alone", function() {
        const story = createStory(createDocumentData([{ name: "Model A" }]));
        const other = createStory(createDocumentData([{ name: "Model A" }]));
        const viewer = story.document.setup.viewer;
        const before = viewer.toData();

        expect(size(viewer.rootElement)).to.equal("100%");
        viewer.ins.annotationFontSize.setOption("150%");
        story.update();

        expect(size(viewer.rootElement)).to.equal("150%");
        expect(size(other.document.setup.viewer.rootElement)).to.equal("100%");
        expect(viewer.toData()).to.deep.equal(before);
        expect(viewer.snapshotProperties).not.to.include(viewer.ins.annotationFontSize);
    });

    it("applies the selection when a root is attached and allows returning to normal size", function() {
        const story = createStory(createDocumentData([{ name: "Model A" }]));
        const viewer = story.document.setup.viewer;
        const root = viewer.rootElement;
        viewer.rootElement = null;
        viewer.ins.annotationFontSize.setOption("200%");
        story.update();
        viewer.rootElement = root;
        expect(size(viewer.rootElement)).to.equal("200%");

        viewer.ins.annotationFontSize.setOption("100%");
        story.update();
        expect(size(viewer.rootElement)).to.equal("100%");
    });
});
