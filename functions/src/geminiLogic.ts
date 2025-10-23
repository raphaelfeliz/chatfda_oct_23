/*
FILE PATH: C:\dev\aiStudio\widget_prototype_V2.1\widget_poc_v3\functions\src\geminiLogic.ts
PURPOSE: Contains all business logic for calling the Gemini AI.
SUMMARY:
- Imports @google/genai SDK.
- Retrieves API key from process.env (set by Secret Manager).
- Imports types and KB data from local/shared paths.
- Exports 'getAIResponseAndFacets', which builds a prompt,
  calls Gemini with a strict JSON schema, and returns a structured response.
IMPORTS:
- {GoogleGenAI, Type} from "@google/genai"
- {Facet, Product} from "@shared/types" (Shared from front-end)
- {knowledgeBase} from "./kb_data" (Local to backend)
EXPORTS:
- AIExtractionResponse (interface)
- getAIResponseAndFacets (async function)
CHANGE HISTORY:
- 2025-10-23: Initial creation from target geminiService.ts.
- 2025-10-23: (MOD) Updated type import path to use '@shared/types'.
- 2025-10-23: (MOD) Updated kb_data import path to be local ('./kb_data').
- 2025-10-23: (MOD) Removed console.error for API_KEY (it's handled by secrets).
- 2025-10-23: (FIX) Corrected SDK response path and fixed max-len lint errors.
- 2025-10-23: (FIX) Replaced '@shared/types' alias with relative import '../../src/types' to fix module resolution.
*/

import {GoogleGenAI, Type} from "@google/genai";
// MODIFIED: Use the @shared alias to import from the front-end src/
import {Facet, Product} from "../../src/types";
// MODIFIED: Use a local path for the kb_data we just moved
import {knowledgeBase} from "./kb_data";

export interface AIExtractionResponse {
  knowledgeBaseAnswer: string;
  humanHandoffMessage: string;
  extractedFacets: {[key: string]: string};
  talkToHuman: boolean;
}

export const getAIResponseAndFacets = async (
  userInput: string,
  availableFacets: Facet[],
  filteredProducts: Product[],
): Promise<AIExtractionResponse> => {
  // Create the GoogleGenAI client inside the handler so we can fail-fast
  // if the API key isn't present in the environment.
  const API_KEY = process.env.API_KEY;
  if (!API_KEY) {
    console.error("CRITICAL: API_KEY is missing from environment!");
    return {
      knowledgeBaseAnswer: "Erro interno: A chave da API não está configurada.",
      humanHandoffMessage: "",
      extractedFacets: {},
      talkToHuman: false,
    };
  }
  const ai = new GoogleGenAI({apiKey: API_KEY});

  const model = "gemini-1.5-flash"; // Using 1.5-flash as 2.5 is not a public model

  const facetsForAI = availableFacets.filter(
    (facet) => facet.attribute !== "largura",
  );

  const relevantFacets = facetsForAI.map((facet) => {
    const options = [
      ...new Set(
        filteredProducts
          .map((p) => p[facet.attribute]?.toString())
          .filter(Boolean),
      ),
    ] as string[];
    return {
      attribute: facet.attribute,
      title: facet.title,
      options: options.slice(0, 10),
    };
  });

  // LINT FIX: Broken systemInstruction into multiple lines
  const systemInstruction =
    `Você é um assistente especialista em esquadrias de alumínio (portas e janelas). ` +
    `Sua tarefa é quádrupla:\n` +
    `1.  **Responder à pergunta do usuário**: Use APENAS a "Base de Conhecimento" fornecida. ` +
    `Seja conciso e direto. Se a informação não estiver na base, deixe o campo 'knowledgeBaseAnswer' em branco.\n` +
    `2.  **Extrair Atributos (Facets)**: Analise a mensagem do usuário para extrair valores para os atributos de ` +
    `produto em "Atributos Disponíveis". Siga estas regras:\n` +
    `    - **Prioridade 1: Correspondência Exata.** Se a entrada do usuário corresponder EXATAMENTE a uma das ` +
    `"options" de um atributo, extraia esse valor.\n` +
    `    - **Prioridade 2: Termo Ambíguo.** Se a entrada do usuário for um termo geral que aparece em múltiplas ` +
    `"options" (ex: 'correr' está em 'janela-correr' e 'porta-correr'), extraia o termo geral (ex: 'correr').\n` +
    `    - **Caso contrário**, deixe o valor do atributo em branco.\n` +
    `3.  **Identificar Intenção**: Analise a mensagem para ver se o usuário quer falar com uma pessoa ou negociar.\n` +
    `    - Se usar palavras como "vendedor", "humano", "pessoa", "atendente", defina 'talkToHuman' como true.\n` +
    `    - Se usar palavras como "negociar", "fechar", "comprar", "fazer pedido", defina 'talkToHuman' como true.\n` +
    `    - Se a intenção humana não for detectada, 'talkToHuman' deve ser false.\n` +
    `4.  **Formular Mensagem de Handoff**: Se 'talkToHuman' for true, preencha o campo 'humanHandoffMessage' com o ` +
    `texto EXATO: "Se preferir, posso te conectar com um especialista para finalizar a compra ou tirar dúvidas. ` +
    `Por favor, clique no botão verde abaixo.". Se 'talkToHuman' for false, deixe este campo em branco.\n` +
    `\n` +
    `Responda SEMPRE no formato JSON especificado.\n` +
    `\n` +
    `Base de Conhecimento:\n` +
    `---\n` +
    `${knowledgeBase}\n` +
    `---\n` +
    `\n` +
    `Atributos Disponíveis (com opções válidas do catálogo filtrado):\n` +
    `---\n` +
    `${JSON.stringify(relevantFacets, null, 2)}\n` +
    `---\n`;

  try {
    const response = await ai.models.generateContent({
      model: model,
      contents: [{role: "user", parts: [{text: userInput}]}],
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            knowledgeBaseAnswer: {
              type: Type.STRING,
              description:
                "A resposta concisa para a pergunta factual do usuário, " +
                "baseada estritamente na Base de Conhecimento. Deixe em branco se " +
                "não houver pergunta ou se a resposta não estiver na base.",
            },
            humanHandoffMessage: {
              type: Type.STRING,
              description:
                "Preencha com o texto de handoff EXATO se 'talkToHuman' " +
                "for true. Caso contrário, deixe em branco.",
            },
            extractedFacets: {
              type: Type.OBJECT,
              description:
                "Um objeto contendo os atributos e valores extraídos da " +
                "mensagem do usuário.",
              properties: facetsForAI.reduce(
                (acc, facet) => {
                  acc[facet.attribute] = {type: Type.STRING};
                  return acc;
                },
                {} as Record<string, {type: Type}>,
              ),
            },
            talkToHuman: {
              type: Type.BOOLEAN,
              description:
                "Defina como 'true' se a mensagem indicar desejo de falar " +
                "com um vendedor/humano ou intenção de comprar/negociar. " +
                "Caso contrário, 'false'.",
            },
          },
          required: [
            "knowledgeBaseAnswer",
            "humanHandoffMessage",
            "extractedFacets",
            "talkToHuman",
          ],
        },
      },
    });

    // BUG FIX: Corrected path to response text.
    // Removed the extra '.response'
    // Safely navigate the SDK response structure. The SDK types allow
    // optional fields, so use optional chaining and a runtime type check
    // to satisfy the compiler and provide a clearer error when missing.
    const jsonText = response?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof jsonText !== "string" || jsonText.trim() === "") {
      throw new Error("No JSON text returned from API (missing or empty).");
    }

    const parsedResponse = JSON.parse(jsonText) as AIExtractionResponse;

    // Clean up empty strings from Gemini's response
    const cleanedFacets: {[key: string]: string} = {};
    for (const key in parsedResponse.extractedFacets) {
      if (!Object.prototype.hasOwnProperty.call(parsedResponse.extractedFacets, key)) continue;
      const value = parsedResponse.extractedFacets[key];
      if (value) {
        cleanedFacets[key] = value;
      }
    }
    parsedResponse.extractedFacets = cleanedFacets;

    return parsedResponse;
  } catch (error) {
    console.error("Error calling Gemini API:", error);
    return {
      knowledgeBaseAnswer:
        "Desculpe, não consegui processar sua solicitação no momento. " +
        "Por favor, tente selecionar uma das opções abaixo.",
      humanHandoffMessage: "",
      extractedFacets: {},
      talkToHuman: false,
    };
  }
};
