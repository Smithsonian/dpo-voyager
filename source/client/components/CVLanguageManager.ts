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

import Component, { types } from "@ff/graph/Component";
import { ILanguage, ILanguageOption } from "client/schema/setup";
import { ELanguageType, TLanguageType, ELanguageStringType, DEFAULT_LANGUAGE } from "client/schema/common";
import CVAssetReader from "./CVAssetReader";
import { ITagUpdateEvent } from "./CVModel2";
import { enumToArray } from "@ff/core/types";

////////////////////////////////////////////////////////////////////////////////

/**
 * A string to display, with what is needed to translate it.
 *
 * Short text is its own dictionary key. Anything long enough that editing a word would invalidate
 * every translation of it, or that reads badly as a key, gets an explicit `key` instead and keeps
 * `text` as what to show while no translation exists. `args` fill the `{0}`, `{1}`, ...
 * placeholders after the lookup, so a message that names a file stays a single key.
 */
export interface ILocalizedString {
    /** Text to display where the dictionary has no entry. */
    text: string;
    /** Dictionary key. Defaults to `text`. */
    key?: string;
    /** Values for the `{0}`, `{1}`, ... placeholders. */
    args?: (string | number)[];
}

/** Substitutes `{0}`, `{1}`, ... in `text` with `args`. Unmatched placeholders are left alone. */
function format(text: string, args: (string | number)[]): string
{
    return text.replace(/\{(\d+)\}/g, (placeholder, index) =>
        args[index] !== undefined ? String(args[index]) : placeholder);
}

export interface ITranslation {
    [key: string]: string;
}


/**
 * Component that manages current language options and
 * facilitates the switching of languages.
 */
export default class CVLanguageManager extends Component
{
    static readonly typeName: string = "CVLanguageManager";

    static readonly text: string = "Language";
    static readonly icon: string = "";

    private _sceneSetupTranslations: ITranslation = {}; // and its translations

    private _uiLanguageTranslations: ITranslation = {}; // Translations for ui language

    private _sceneLanguages: {[key in TLanguageType]?: ILanguageOption} = {}; // All available languages in the scene

    private _activeSeneLanguageTranslations: ITranslation = {};  // Translation in the active language

    static readonly isSystemSingleton = true;

    protected static readonly ins = {
        enabled: types.Boolean("Language.Enabled", false),
        uiLanguage: types.Enum("Interface.Language", ELanguageType, {
            preset: ELanguageType[DEFAULT_LANGUAGE],
            enum: ELanguageType,
            options: enumToArray(ELanguageStringType).map(key => ELanguageStringType[key])
        }),
        primarySceneLanguage: types.Enum("Interface.Language", ELanguageType, {
            preset: ELanguageType[DEFAULT_LANGUAGE],
            enum: ELanguageType,
            options: enumToArray(ELanguageStringType).map(key => ELanguageStringType[key])
        }),
        activeLanguage: types.Enum("Interface.Language", ELanguageType, {
            preset: ELanguageType[DEFAULT_LANGUAGE],
            enum: ELanguageType,
            options: enumToArray(ELanguageStringType).map(key => ELanguageStringType[key])
        }),
    };

    protected static readonly outs = {
        /* exception to default language: in absence of any dictionary, this is always EN */
        activeLanguage: types.Enum("Interface.Language", ELanguageType, ELanguageType.EN ),
        uiLanguage: types.Enum("Interface.Language", ELanguageType, ELanguageType.EN ),
    };

    ins = this.addInputs(CVLanguageManager.ins);
    outs = this.addOutputs(CVLanguageManager.outs);

    protected get assetReader() {
        return this.getMainComponent(CVAssetReader);
    }
    get sceneLanguages() {
        return Object.values(this._sceneLanguages);
    }

    /**
     * 
     * @returns Full text string of the currently selected language
     */
    nameString() :string
    {
        return ELanguageStringType[ELanguageType[this.ins.activeLanguage.value]];
    }

    codeString()
    {
        return ELanguageType[this.ins.activeLanguage.value] as TLanguageType;
    }

    create()
    {
        super.create(); 
    }

    update()
    {
        const { ins, outs } = this;
        
        if(this.sceneLanguages.length == 0 && ins.activeLanguage.value == outs.activeLanguage.value) {
            this.addLanguage(outs.activeLanguage.value);
            //return;
        }

        if (ins.activeLanguage.changed && ((ins.activeLanguage.value != outs.activeLanguage.value) 
            || (Object.keys(this._activeSeneLanguageTranslations).length === 0))) {
            const newLanguage = ins.activeLanguage.value;
            this.addLanguage(newLanguage);
            this.assetReader.getSystemJSON("language/string.resources." + ELanguageType[this.ins.activeLanguage.value].toLowerCase() + ".json").then( json => {
                this._activeSeneLanguageTranslations = json;
                this.updateLanguage(newLanguage);
                
                //this.analytics.sendProperty("Menu.Language", outs.language.value);
            });          
        }

        if (ins.uiLanguage.changed) {
            this.assetReader.getSystemJSON("language/string.resources." + ELanguageType[this.ins.uiLanguage.value].toLowerCase() + ".json").then( json => {
                this._uiLanguageTranslations = json;
                this.updateUILanguage(ins.uiLanguage.value);
            });
        }

        return true;
    }

    fromData(data: ILanguage)
    {
        const { ins, outs } = this;
        data = data || {} as ILanguage;

        const language = ELanguageType[data.language || "EN"] ?? ELanguageType[DEFAULT_LANGUAGE];
        this.ins.primarySceneLanguage.setValue(ELanguageType[data.language || "EN"] ?? ELanguageType[DEFAULT_LANGUAGE]);

        this.assetReader.getSystemJSON("language/string.resources." + ELanguageType[this.ins.primarySceneLanguage.value].toLowerCase() + ".json").then(json => 
            {this._sceneSetupTranslations = json});

        ins.activeLanguage.setValue(language);
    }

    toData(): ILanguage
    {
        const ins = this.ins;

        return {
            language: ELanguageType[ins.activeLanguage.getValidatedValue()] as TLanguageType,
        };
    }

    addLanguage(language: ELanguageType) {
        this._sceneLanguages[ELanguageType[language]] ??= { id: language, name: ELanguageStringType[ELanguageType[language]] };
    }

    getLocalizedString(text: string): string
    {
        return  this.getLocalizedStringIn (text, this._activeSeneLanguageTranslations, ELanguageType[this.outs.activeLanguage.value]);
    }

    getUILocalizedString(text: string | ILocalizedString): string
    {   
        const string :ILocalizedString = typeof text === "string" ? { text } : text;
        const key = string.key ?? string.text;

        const localized = this.getLocalizedStringIn(key, this._uiLanguageTranslations, ELanguageType[this.outs.uiLanguage.value]);
        // getLocalizedStringIn() echoes the key back when the dictionary has no entry for it.
        // An explicit key is an identifier, not display text, so `text` is what to show instead.
        const result = localized === key ? string.text : localized;

        return string.args ? format(result, string.args) : result;
    }

    getSceneSetupLocalizedString(text: string): string
    {   
        return this.getLocalizedStringIn(text, this._sceneSetupTranslations, this.ins.primarySceneLanguage.value.toString());
    }

    protected getLocalizedStringIn(text: string, dictionary :ITranslation = {}, languageString: string): string {
        
        if(dictionary === undefined) {
            return text;
        }
        
        if(ENV_DEVELOPMENT && typeof dictionary[text] === "undefined" 
            && ELanguageType[this.ins.activeLanguage.value] != DEFAULT_LANGUAGE 
            && this.ins.activeLanguage.value == this.outs.activeLanguage.value //Prevent showing this message if dictionary is loading
        ){
            console.groupCollapsed(`Missing translation string "${text}" for "${ELanguageStringType[languageString]}"`);
            console.trace();
            console.groupEnd();
        }
        return dictionary[text] || text;
    }

    protected updateLanguage = (language: ELanguageType) => 
    {
        const { ins, outs } = this;
        if(ins.activeLanguage.value === language){
            outs.activeLanguage.setValue(language);
            this.emit<ITagUpdateEvent>({ type: "tag-update" });
        }
    }

    protected updateUILanguage = (uiLanguage: ELanguageType) => 
    {
        const { ins, outs } = this;
        if(ins.uiLanguage.value === uiLanguage){
            outs.uiLanguage.setValue(uiLanguage);
        }
    }
}