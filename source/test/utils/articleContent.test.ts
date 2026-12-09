import { expect } from "chai";

import { isArticleRelativeUrl, mapArticleUrls, markUnsizedVideos, unmarkUnsizedVideos, unwrapMediaPreviews } from "client/utils/articleContent";

describe("articleContent", function(){
  describe("isArticleRelativeUrl()", function(){
    it("accepts paths relative to the article", function(){
      for(const url of ["audio.mp3", "./audio.mp3", "../models/model.glb", "media/http-cats.png"]){
        expect(isArticleRelativeUrl(url), url).to.be.true;
      }
    });

    it("rejects absolute URLs, root paths, fragments and queries", function(){
      for(const url of ["", "https://example.com/a.mp3", "http://example.com", "mailto:a@example.com", "data:image/png;base64,AAAA", "blob:http://localhost/1234", "/scenes/a/audio.mp3", "//example.com/a.mp3", "#section", "?q=1"]){
        expect(isArticleRelativeUrl(url), url).to.be.false;
      }
    });
  });

  describe("mapArticleUrls()", function(){
    it("maps src, href and poster", function(){
      const content = `<p><a href="a.mp3">a</a><img src="b.jpg"><video poster="c.jpg"><source src="d.mp4"></video></p>`;
      expect(mapArticleUrls(content, url => "x/" + url)).to.equal(
        `<p><a href="x/a.mp3">a</a><img src="x/b.jpg"><video poster="x/c.jpg"><source src="x/d.mp4"></video></p>`
      );
    });

    it("leaves TinyMCE's internal attributes and other text alone", function(){
      const content = `<p data-mce-src="a.jpg" title="src=&quot;b&quot;">src="c.jpg"</p>`;
      expect(mapArticleUrls(content, url => "x/" + url)).to.equal(content);
    });
  });

  describe("unwrapMediaPreviews()", function(){
    it("returns content without previews as it is", function(){
      const content = `<p>Text <iframe src="https://example.com" referrerpolicy="origin"></iframe></p>`;
      expect(unwrapMediaPreviews(content)).to.equal(content);
    });

    it("restores an iframe's original attributes", function(){
      // as stored by previous versions of the article editor
      const content = `<p>para <span class="mce-preview-object mce-object-iframe" contenteditable="false" data-mce-object="iframe" data-mce-p-allowfullscreen="allowfullscreen" data-mce-p-allow="autoplay; encrypted-media" data-mce-p-frameborder="0" data-mce-p-src="https://www.youtube.com/embed/x" data-mce-p-title="YouTube video player"><iframe src="https://www.youtube.com/embed/x" width="560" height="315" frameborder="0" allowfullscreen="allowfullscreen" data-mce-src="https://www.youtube.com/embed/x"></iframe><span class="mce-shim"></span></span></p>`;
      const template = document.createElement("template");
      template.innerHTML = unwrapMediaPreviews(content);
      expect(template.content.querySelectorAll("span")).to.have.length(0);
      const iframe = template.content.querySelector("p > iframe");
      expect(iframe).to.be.ok;
      expect(iframe.getAttribute("src")).to.equal("https://www.youtube.com/embed/x");
      expect(iframe.getAttribute("allow")).to.equal("autoplay; encrypted-media");
      expect(iframe.getAttribute("title")).to.equal("YouTube video player");
      expect(iframe.getAttribute("width")).to.equal("560");
      expect(iframe.hasAttribute("data-mce-src")).to.be.false;
    });

    it("restores audio elements", function(){
      const content = `<p><span class="mce-preview-object mce-object-audio" contenteditable="false" data-mce-object="audio" data-mce-p-src="audio.mp3" data-mce-p-controls="controls"><audio src="audio.mp3" controls="controls" data-mce-src="audio.mp3"></audio><span class="mce-shim"></span></span></p>`;
      expect(unwrapMediaPreviews(content)).to.equal(`<p><audio src="audio.mp3" controls="controls"></audio></p>`);
    });
  });

  describe("markUnsizedVideos() / unmarkUnsizedVideos()", function(){
    it("takes the editor's default dimensions off videos written without any", function(){
      const marked = markUnsizedVideos(`<p><video controls src="a.mp4"></video><video width="640" src="b.mp4"></video></p>`);
      expect(marked).to.equal(`<p><video controls="" src="a.mp4" data-sv-unsized=""></video><video width="640" src="b.mp4"></video></p>`);
      // as the editor saves it
      const saved = marked.replace(`<video controls=""`, `<video width="300" height="150" controls="controls"`);
      expect(unmarkUnsizedVideos(saved)).to.equal(`<p><video controls="controls" src="a.mp4"></video><video width="640" src="b.mp4"></video></p>`);
    });

    it("keeps dimensions given in the editor", function(){
      const saved = `<video width="400" height="225" src="a.mp4" data-sv-unsized=""></video>`;
      expect(unmarkUnsizedVideos(saved)).to.equal(`<video width="400" height="225" src="a.mp4"></video>`);
    });

    it("leaves articles without videos as they are", function(){
      const content = `<p>a&nbsp;b</p>`;
      expect(markUnsizedVideos(content)).to.equal(content);
      expect(unmarkUnsizedVideos(content)).to.equal(content);
    });
  });
});
