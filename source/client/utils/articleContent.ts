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

/**
 * URL attributes of article elements: images, media and their sources, links.
 * The leading whitespace keeps TinyMCE's internal copies (`data-mce-src`...) out.
 */
const urlAttributes = /(\s(?:src|href|poster)=")([^"]*)(")/g;

/**
 * Whether an article URL points to a file relative to the article.
 * Absolute URLs (`https:`, `mailto:`, `data:`, `blob:`...), root-relative paths,
 * fragments and queries are not.
 */
export function isArticleRelativeUrl(url: string): boolean
{
    return !!url && !/^(?:[a-z][a-z\d+.\-]*:|[\/#?])/i.test(url);
}

/**
 * Replaces the URLs of an article's images, media and links.
 */
export function mapArticleUrls(content: string, map: (url: string) => string): string
{
    return content.replace(urlAttributes, (match, pre, url, post) => pre + map(url) + post);
}

/**
 * Articles used to be stored straight from the editor's DOM, where TinyMCE's media plugin
 * replaces each iframe, video or audio element with a preview: a wrapper holding
 * the original attributes as `data-mce-p-*` and a copy of the element with only some of them
 * (no `allow`, `title`, `referrerpolicy`...). This puts the original elements back.
 */
export function unwrapMediaPreviews(content: string): string
{
    if (content.indexOf("data-mce-") === -1) {
        return content;
    }

    // inert: nothing loads
    const template = document.createElement("template");
    template.innerHTML = content;
    const root = template.content;

    root.querySelectorAll("[data-mce-object]").forEach(wrapper => {
        const name = wrapper.getAttribute("data-mce-object");
        const media = Array.from(wrapper.children).find(child => child.localName === name);
        if (!media) {
            return;
        }
        for (const attribute of Array.from(wrapper.attributes)) {
            if (attribute.name.startsWith("data-mce-p-")) {
                media.setAttribute(attribute.name.substring("data-mce-p-".length), attribute.value);
            }
        }
        wrapper.replaceWith(media);
    });

    root.querySelectorAll("*").forEach(element => {
        for (const attribute of Array.from(element.attributes)) {
            if (attribute.name.startsWith("data-mce-")) {
                element.removeAttribute(attribute.name);
            }
        }
    });

    return template.innerHTML;
}

/** Marks videos written without dimensions, see {@link markUnsizedVideos}. */
const unsized = "data-sv-unsized";

/** TinyMCE's media plugin gives videos without dimensions these, which then get saved. */
const defaultVideoSize = { width: "300", height: "150" };

function editVideos(content: string, selector: string, edit: (video: Element) => void): string
{
    const template = document.createElement("template");
    template.innerHTML = content;
    template.content.querySelectorAll(selector).forEach(edit);
    return template.innerHTML;
}

/**
 * Marks the videos of an article that have no dimensions, before it goes into the editor:
 * once saved, {@link unmarkUnsizedVideos} takes TinyMCE's default dimensions off them again.
 */
export function markUnsizedVideos(content: string): string
{
    if (content.indexOf("<video") === -1) {
        return content;
    }
    return editVideos(content, "video:not([width]):not([height])", video => video.setAttribute(unsized, ""));
}

/**
 * Takes the dimensions TinyMCE gave videos marked by {@link markUnsizedVideos} off them,
 * unless they were resized in the editor.
 */
export function unmarkUnsizedVideos(content: string): string
{
    if (content.indexOf(unsized) === -1) {
        return content;
    }
    return editVideos(content, `video[${unsized}]`, video => {
        if (video.getAttribute("width") === defaultVideoSize.width && video.getAttribute("height") === defaultVideoSize.height) {
            video.removeAttribute("width");
            video.removeAttribute("height");
        }
        video.removeAttribute(unsized);
    });
}
