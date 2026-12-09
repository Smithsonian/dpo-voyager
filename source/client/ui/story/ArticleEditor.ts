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

/* Import TinyMCE */
import tinymce from 'tinymce';

/* Default icons are required for TinyMCE 5.3 or above */
import 'tinymce/icons/default';

/* A theme is also required */
import 'tinymce/themes/silver';

import 'tinymce/models/dom/model';

/* Import the skin */
import './editor_css/skin.min.css';

/* Import plugins */
import 'tinymce/plugins/link';
import 'tinymce/plugins/lists';
import 'tinymce/plugins/image';
import 'tinymce/plugins/media';

/* Import content css */
import contentUiCss from './editor_css/content.ui.min.css?raw';
import contentCss from './editor_css/content.min.css?raw';
import contentOverrides from './editor_css/overrides.css?raw';

import Notification from "@ff/ui/Notification";
import MessageBox from "@ff/ui/MessageBox";

import SystemView, { customElement } from "@ff/scene/ui/SystemView";

import CVAssetManager from "../../components/CVAssetManager";
import CVAssetReader from "../../components/CVAssetReader";
import CVAssetWriter from "../../components/CVAssetWriter";

import CVMediaManager, { IAssetOpenEvent, IAssetRenameEvent } from "../../components/CVMediaManager";
import CVStandaloneFileManager from "../../components/CVStandaloneFileManager";
import CVReader from "../../components/CVReader";

import { isArticleRelativeUrl, mapArticleUrls, markUnsizedVideos, unmarkUnsizedVideos, unwrapMediaPreviews } from "../../utils/articleContent";


////////////////////////////////////////////////////////////////////////////////

@customElement("sv-article-editor")
export default class ArticleEditor extends SystemView
{
    /**
     * HTML attributes TinyMCE's schema doesn't know of, which articles keep: embed codes rely on iframes'
     * "referrerpolicy" (YouTube's does). Left out on purpose: iframes' "srcdoc" (HTML that wouldn't be
     * sanitized), links' "ping" (tracking).
     */
    private static readonly addedAttributes: Record<string, string[]> = {
        a: [ "referrerpolicy" ],
        details: [ "name" ],
        iframe: [ "referrerpolicy" ],
        img: [ "decoding", "fetchpriority", "referrerpolicy" ],
        source: [ "width", "height" ],
        video: [ "playsinline" ],
    };

    private _container: HTMLDivElement = null;
    private _overlay: HTMLElement = null;
    private _assetPath: string = "";

    protected get mediaManager() {
        return this.system.getMainComponent(CVMediaManager);
    }
    protected get assetManager() {
        return this.system.getMainComponent(CVAssetManager);
    }
    protected get assetReader() {
        return this.system.getMainComponent(CVAssetReader);
    }
    protected get assetWriter() {
        return this.system.getMainComponent(CVAssetWriter);
    }
    protected get standaloneFileManager() {
        return this.system.getMainComponent(CVStandaloneFileManager, true);
    }
    protected get articleReader() {
        return this.system.getComponent(CVReader);
    }

    openArticle(assetPath: string)
    {
        if (this._assetPath) {
            return this.closeArticle().then(() => this.readArticle(assetPath));
        }

        return this.readArticle(assetPath);
    }

    saveArticle()
    {
        if (this._assetPath) {
            this.writeArticle();
        }
    }

    closeArticle()
    {
        if (tinymce.activeEditor.isDirty() && this._assetPath) {
            return MessageBox.show("Close Article", "Would you like save your changes?", "warning", "yes-no").then(result => {
                if (result.ok) {
                    return this.writeArticle().then(() => this.clearArticle());
                }
                else {
                    return this.clearArticle();
                }
            });
        }

        return this.clearArticle();
    }

    protected readArticle(assetPath: string)
    {
        return this.assetReader.getText(assetPath)
        .then(content => this.parseArticle(content, assetPath))
        .catch(e=>{
            return `
                <h2>Article not found at ${assetPath}</h2>
                <p>
                    ${e}
                </p>
            `;
        })
        .then(content => {
            // set first: URLs in the content are resolved against the article's location
            this._assetPath = assetPath;
            tinymce.activeEditor.setContent(content);
        }).then(() => {
            tinymce.activeEditor.setDirty(false);
            if(this._overlay.parentElement === this) {
                this.removeChild(this._overlay);
            }
        });
    }

    protected parseArticle(content: string, articlePath: string): Promise<string>
    {
        // remove line breaks
        content = content.replace(/[\n\r]/g, "");

        content = markUnsizedVideos(unwrapMediaPreviews(content));

        // transform article-relative to absolute URLs
        const articleBasePath = this.assetManager.getAssetBasePath(articlePath);

        content = mapArticleUrls(content, url => isArticleRelativeUrl(url)
            ? this.assetManager.getAssetUrl(articleBasePath + url) : url);

        return Promise.resolve(content);
    }

    protected writeArticle()
    {
        const basePath = this.assetManager.getAssetBasePath(this._assetPath);

        // serialized, not "raw": the editor's DOM holds previews in place of iframe, video and audio elements
        let content = unmarkUnsizedVideos(tinymce.activeEditor.getContent());

        // transform absolute to article-relative URLs
        const sceneUrl = this.assetManager.getAssetUrl("");
        content = mapArticleUrls(content, url => {
            if(url.startsWith("blob:")) {
                url = this.standaloneFileManager.blobUrlToFileUrl(url);
                return url.replace(CVMediaManager.articleFolder + "/", '');
            }
            // keep URLs already relative to the article, links to other sites, anchors... as written
            if (isArticleRelativeUrl(url) || !url.startsWith(sceneUrl)) {
                return url;
            }

            return this.assetManager.getRelativeAssetPath(url, basePath);
        });

        return this.assetWriter.putText(content, this._assetPath)
            .then(() => {
                tinymce.activeEditor.setDirty(false);
                this.articleReader.ins.articleId.set();
                new Notification(`Article successfully written to '${this._assetPath}'`, "info");
            })
            .catch(error => {
                new Notification(`Failed to write article to '${this._assetPath}': ${error.message}`, "error");
            });
    }

    protected clearArticle()
    {
        tinymce.activeEditor.setContent("");
        this._assetPath = "";
        tinymce.activeEditor.setDirty(false);

        this.appendChild(this._overlay);

        return Promise.resolve();
    }

    

    protected firstConnected()
    {
        super.firstConnected();
        this.classList.add("sv-article-editor");

        this._container = this.appendElement("div");
        this._container.classList.add("sv-container");
        this._container.id = "editor_wrapper"

        this._overlay = this.appendElement("div");
        this._overlay.classList.add("sv-overlay");
    }

    protected connected()
    {
        super.connected();
        this.mediaManager.on<IAssetOpenEvent>("asset-open", this.onOpenAsset, this);
        this.mediaManager.on<IAssetRenameEvent>("asset-rename", this.onRenameAsset, this);

        this._container.id = "editor_wrapper"

        tinymce.init({
            selector: "#editor_wrapper",
            plugins: "image link lists media",
            toolbar: 'saveButton closeButton | undo redo | link image media | bold italic | alignleft aligncenter alignright alignjustify | bullist numlist | outdent indent | styles',
            menubar: false,
            skin: false,
            height: "100%",
            resize: false,
            branding: false,
            automatic_uploads: true,
            images_reuse_filename: true,
            // ask: "https" would turn links to the scene's files ("audio.mp3") into "https://audio.mp3"
            link_assume_external_targets: true,
            paste_as_text: true,
            content_css: false,
            font_css: this.assetReader.getSystemAssetUrl("fonts/fonts.css"),
            content_style: [contentCss, contentUiCss, contentOverrides].join('\n'),
            convert_urls: false,
            // articles are loaded and saved through TinyMCE's parser: keep characters as written ("é", not "&eacute;"),
            // and style sheets
            entity_encoding: "raw",
            valid_children: "+body[style]",
            // Keep any element and attribute TinyMCE's schema doesn't know of (SVG, MathML, custom elements,
            // empty icon elements, event handlers and scripts too), as articles were before they went through
            // its parser. Dropping them protected nothing: the reader shows articles as they are stored,
            // and whoever can save an article can write any file.
            valid_elements: "*[*]",
            // resolve URLs entered relative to the article, as the reader does: inserted media can play in the editor
            urlconverter_callback: (url: string) => (this._assetPath && isArticleRelativeUrl(url))
                ? this.assetManager.getAssetUrl(this.assetManager.getAssetBasePath(this._assetPath) + url) : url,
            image_caption: true,
            link_default_target: '_blank',
            //link_target_list: false,

            images_upload_handler: (file, progress) => new Promise((resolve, reject) => {
                const filename = this.mediaManager.getUniqueName(CVMediaManager.articleFolder + "/" + file.filename());
                const fullPath = CVMediaManager.articleFolder + "/" + filename;
                this.mediaManager.uploadFile(fullPath, file.blob()).
                    then( () => { resolve(this.assetManager.getAssetUrl(fullPath))});
            }),

            init_instance_callback: (editor) => {
                editor.editorUpload.addFilter((img) => {
                    const blobInfo = editor.editorUpload.blobCache.getByUri(img.src);
                    if(blobInfo) {
                        if(this.standaloneFileManager) {
                            const filename = this.mediaManager.getUniqueName(CVMediaManager.articleFolder + "/" + blobInfo.filename());
                            const fullPath = CVMediaManager.articleFolder + "/" + filename;
                            this.mediaManager.uploadFile(fullPath, blobInfo.blob())
                            img.src = this.assetManager.getAssetUrl(fullPath);
                        }
                        else {
                            return true;
                        }
                    }
                    return false;
                });
            },

            setup: (editor) => {
                editor.on("PreInit", () => {
                    for (const [name, attributes] of Object.entries(ArticleEditor.addedAttributes)) {
                        const rule = editor.schema.getElementRule(name);
                        attributes.filter(attribute => rule && !rule.attributes[attribute]).forEach(attribute => {
                            rule.attributes[attribute] = {};
                            rule.attributesOrder.push(attribute);
                        });
                    }
                });

                editor.ui.registry.addButton('saveButton', {
                    text: 'Save',
                    icon: 'save',
                    onAction: (_) => {
                        this.saveArticle();
                    }
                });

                editor.ui.registry.addButton('closeButton', {
                    text: 'Close',
                    icon: 'close',
                    onAction: (_) => {
                        this.closeArticle();
                    }
                });

                /*editor.on('init', function(args) {
                    editor = args.target;
            
                    editor.on('NodeChange', function(e) {
                        if (e && e.element.nodeName.toLowerCase() == 'img') {
                            tinymce.DOM.setAttribs(e.element, {'height': "100%", 'max-width': "100%"});
                        }
                    });
                });*/
            },
        });       
    }

    protected disconnected()
    {
        this.mediaManager.off<IAssetRenameEvent>("asset-rename", this.onRenameAsset, this);
        this.mediaManager.off<IAssetOpenEvent>("asset-open", this.onOpenAsset, this);

        tinymce.activeEditor.remove();
        super.disconnected();
    }

    protected onOpenAsset(event: IAssetOpenEvent)
    {
        // if there is no asset, close any current article
        if(event.asset === null ) {
            if(this._assetPath) {
                this.closeArticle();
            }
        }
        // if opened asset is of type text/*, open it in the editor
        else if (event.asset.info.type.startsWith("text/")) {
            this.openArticle(event.asset.info.path);
        }
    }

    protected onRenameAsset(event: IAssetRenameEvent)
    {
        // update asset path
        if(event.oldPath === this._assetPath ) {
            this._assetPath = event.newPath;
        }
    }
}