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

import { TextureLoader, LoadingManager, Texture, CompressedTexture, LinearFilter, LinearMipmapLinearFilter } from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

////////////////////////////////////////////////////////////////////////////////

export default class TextureReader
{
    static readonly extensions = [ "jpg", "png" ];
    static readonly mimeTypes = [ "image/jpeg", "image/png" ];

    protected textureLoader: TextureLoader;
    protected hdriLoader: HDRLoader;
    protected getKTX2Loader: () => KTX2Loader;


    /**
     * @param getKTX2Loader shared, renderer-initialized KTX2Loader (see CVAssetReader.ktx2Loader)
     */
    constructor(loadingManager: LoadingManager, getKTX2Loader: () => KTX2Loader)
    {
        this.textureLoader = new TextureLoader(loadingManager);
        this.hdriLoader = new HDRLoader(loadingManager);
        this.getKTX2Loader = getKTX2Loader;
    }

    isValid(url: string): boolean
    {
        const extension = url.split(".").pop().toLowerCase();
        return TextureReader.extensions.indexOf(extension) >= 0;
    }

    isValidMimeType(mimeType: string): boolean
    {
        return TextureReader.mimeTypes.indexOf(mimeType) >= 0;
    }

    get(url: string, assetPath: string): Promise<Texture>
    {
        return new Promise((resolve, reject) => {
            if(assetPath.endsWith(".ktx2")) {
                this.getKTX2Loader().load(url, texture => {
                    // KTX2Loader gives uncompressed formats nearest filtering: use the linear
                    // filtering it gives compressed ones (mipmapped when the file has or asks for mipmaps)
                    if(!(texture as CompressedTexture).isCompressedTexture) {
                        texture.magFilter = LinearFilter;
                        texture.minFilter = (texture.mipmaps.length > 1 || texture.generateMipmaps) ? LinearMipmapLinearFilter : LinearFilter;
                    }
                    resolve(texture);
                }, null, errorEvent => {
                    console.error(errorEvent);
                    reject(new Error((errorEvent as any).message));
                });
            }
            else if(assetPath.endsWith(".hdr")) {
                this.hdriLoader.load(url, texture => {
                    resolve(texture);
                }, null, errorEvent => {
                    console.error(errorEvent);
                    reject(new Error((errorEvent as any).message));
                });
            }
            else {
                this.textureLoader.load(url, texture => {
                    resolve(texture);
                }, null, errorEvent => {
                    console.error(errorEvent);
                    reject(new Error((errorEvent as any).message));
                });
            }
        });
    }

    getImmediate(url: string): Texture
    {
        return this.textureLoader.load(url, null, null, errorEvent => {
            console.error(errorEvent);
        });
    }
}