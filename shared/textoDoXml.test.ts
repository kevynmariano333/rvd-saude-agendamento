import { describe, expect, it } from "vitest";
import { textoDoXml } from "./textoDoXml";

describe("texto do XML", () => {
  it("desfaz o & escapado uma vez e escapado duas vezes", () => {
    expect(textoDoXml("JOHNSON &amp; JOHNSON")).toBe("JOHNSON & JOHNSON");
    expect(textoDoXml("JOHNSON &amp;amp; JOHNSON BR I.C.P.S.LTDA")).toBe("JOHNSON & JOHNSON BR I.C.P.S.LTDA");
  });

  it("desfaz as outras entidades, inclusive as numéricas", () => {
    expect(textoDoXml("A &lt; B &gt; C &quot;D&quot; &apos;E&apos; &#39;F&#39; &#38; &#x26;")).toBe(`A < B > C "D" 'E' 'F' & &`);
  });

  it("tira o CDATA e junta os espaços", () => {
    expect(textoDoXml("<![CDATA[  Nome   do   fornecedor ]]>")).toBe("Nome do fornecedor");
  });

  it("deixa como está o que não é entidade", () => {
    expect(textoDoXml("P&G & Cia")).toBe("P&G & Cia");
  });
});
