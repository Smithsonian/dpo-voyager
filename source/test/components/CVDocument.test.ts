import { expect } from "chai";

import { ELanguageType } from "client/schema/common";

import { createDocumentData, createStory } from "../helpers/story";

describe("CVDocument", function() {

    describe("title and introduction", function() {

        /** A story of a scene with the given titles and introductions, by language. */
        function story(collection: any)
        {
            return createStory(createDocumentData([ { name: "Model" } ], [ { collection } ], 0));
        }

        /** The scene's meta collection, as saved. */
        const saved = (s: ReturnType<typeof story>) => s.document.deflateDocument().metas[0].collection;

        /** Switches the scene's language, as the language manager does once its strings are loaded. */
        function switchLanguage(s: ReturnType<typeof story>, language: ELanguageType)
        {
            const languageManager = s.document.setup.language;
            languageManager.ins.activeLanguage.setValue(language, true);
            languageManager.outs.activeLanguage.setValue(language);
        }

        it("are the scene's, in its language", function() {
            const s = story({ titles: { EN: "Collegiate church", FR: "Collégiale" }, intros: { EN: "Hello" } });
            s.update();

            expect(s.document.ins.title.value).to.equal("Collegiate church");
            expect(s.document.ins.intro.value).to.equal("Hello");
        });

        it("follow the language as it switches, before the next update", function() {
            const s = story({ titles: { EN: "Collegiate church", FR: "Collégiale" }, intros: { EN: "Hello", FR: "Bonjour" } });
            s.update();

            // as a view following the language does
            let seen: string[];
            s.document.setup.language.outs.activeLanguage.on("value", () => {
                seen = [ s.document.ins.title.value, s.document.ins.intro.value ];
            });
            switchLanguage(s, ELanguageType.FR);

            expect(seen).to.deep.equal([ "Collégiale", "Bonjour" ]);
        });

        it("are saved as edited, in the language they're edited in", function() {
            const s = story({ titles: { EN: "Collegiate church", FR: "Collégiale" }, intros: { EN: "Hello" } });
            s.update();
            switchLanguage(s, ELanguageType.FR);
            s.update();

            s.document.ins.title.setValue("La collégiale");
            s.document.ins.intro.setValue("Bonjour");
            s.update();

            expect(saved(s).titles).to.deep.equal({ EN: "Collegiate church", FR: "La collégiale" });
            expect(saved(s).intros).to.deep.equal({ EN: "Hello", FR: "Bonjour" });
        });

        it("aren't saved back as the language switches", function() {
            const s = story({ titles: { EN: "Collegiate church", FR: "Collégiale" }, intros: { EN: "Hello" } });
            s.update();
            switchLanguage(s, ELanguageType.FR);
            s.update();

            expect(saved(s).titles).to.deep.equal({ EN: "Collegiate church", FR: "Collégiale" });
            expect(saved(s).intros, "no empty introduction in French").to.deep.equal({ EN: "Hello" });
        });
    });
});
