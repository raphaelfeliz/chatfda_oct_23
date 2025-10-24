/*
FILE PATH:
C:\dev\aiStudio\widget_prototype_V2.1\widget_poc_v3\src\ProductAdvisor.tsx

FILE PURPOSE:
This component acts as the main "Brain" of the product advisor application.
It manages all application state (selected facets, chat history, current question)
and orchestrates the interaction between the deterministic filtering logic
(calculateNextStep) and the AI service (geminiService). It renders the full
two-panel UI (Breadcrumbs/Chat and Questions/Results).

FILE SUMMARY:
This component holds the primary state using `useState`. It calls `calculateNextStep`
to drive the filtering process based on user selections (`handleSelectOption`).
It also handles free-text input by calling the live `getAIResponseAndFacets`
service and feeding extracted facets back into the state machine (`handleSendMessage`),
filtering out nulls. The UI dynamically renders either the next question
(`FacetQuestion`) or the final product list (`ProductResult`).

IMPORTS:
- React hooks (`useState`, `useEffect`, `useCallback`)
- Types from './types' (`Product`, `ChatMessage`, `CurrentQuestion`, `MessageSender`)
- Data from './product_data' (`productData`)
- Logic from './logic/filterLogic' (`calculateNextStep`)
- Service from './services/geminiService' (`getAIResponseAndFacets`)
- UI Components from './components/' (`Breadcrumbs`, `ChatInterface`, etc.)

EXPORTS:
- Default React functional component `ProductAdvisor`

CHANGE HISTORY (ALWAYS UPDATE HERE):
- [2025-10-23] Initial creation based on target App.tsx (4.5.2). Renamed component.
- [2025-10-23] Extracted `calculateNextStep` to logic/filterLogic.ts.
- [2025-10-23] Corrected type-only imports for verbatimModuleSyntax.
- [2025-10-24] (FIX) Added filtering for null values from AI extractedFacets before calling processStateTransition to fix TS2345 build error.

NOTE: This file was originally named App.tsx in the target project.
It has been renamed to ProductAdvisor.tsx to avoid conflict with our existing App.tsx wrapper.
*/

import React, { useState, useEffect, useCallback } from 'react';
// Corrected type/value imports
import type { Product, ChatMessage, CurrentQuestion } from './types';
import { MessageSender } from './types';
import { productData } from './product_data';
import { getAIResponseAndFacets } from './services/geminiService'; // Now calls the live service
import { calculateNextStep } from './logic/filterLogic'; // Imported from separate file
import Breadcrumbs from './components/Breadcrumbs';
import ChatInterface from './components/ChatInterface';
import FacetQuestion from './components/FacetQuestion';
import ProductResult from './components/ProductResult';
import { CloseIcon } from './components/Icons';

// Kept the props interface
interface AppProps {
  onClose: () => void;
}

// Renamed component to ProductAdvisor
const ProductAdvisor: React.FC<AppProps> = ({ onClose }) => {
  const initialFacets = productData.facets.reduce((acc, facet) => {
    acc[facet.attribute] = null;
    return acc;
  }, {} as Record<string, string | null>);

  const [selectedFacets, setSelectedFacets] = useState<Record<string, string | null>>(initialFacets);
  // tempExtractedFacets still holds only strings, as it's the output of the state machine
  const [tempExtractedFacets, setTempExtractedFacets] = useState<Record<string, string>>({});
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([
    { sender: MessageSender.BOT, text: "Olá! Sou um assistente especialista em esquadrias de alumínio. Como posso ajudar você com portas e janelas?" }
  ]);
  const [currentQuestion, setCurrentQuestion] = useState<CurrentQuestion | null>(null);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>(productData.productCatalog);
  const [isFinished, setIsFinished] = useState(false);
  const [isLoadingAI, setIsLoadingAI] = useState(false);
  const [showTalkToHuman, setShowTalkToHuman] = useState(false);

  const processStateTransition = useCallback((
    currentSelections: Record<string, string | null>,
    // This function still expects only strings for temp facets
    currentTemp: Record<string, string>
  ) => {
    // calculateNextStep is now imported
    const {
      newSelections,
      newTempFacets,
      filteredProducts: nextFilteredProducts, // Renamed to avoid shadowing state variable
      nextQuestion,
      isFinished: nextIsFinished // Renamed to avoid shadowing state variable
    } = calculateNextStep(currentSelections, currentTemp);

    setSelectedFacets(newSelections);
    setTempExtractedFacets(newTempFacets); // Output from calculateNextStep is Record<string, string>
    setFilteredProducts(nextFilteredProducts);
    setCurrentQuestion(nextQuestion);
    setIsFinished(nextIsFinished);

    return { nextQuestion }; // Return value remains the same
  }, []);

  // This effect runs once on mount to calculate the initial state and post the first question.
  useEffect(() => {
    const { nextQuestion } = processStateTransition(initialFacets, {}); // Initial temp is empty
    if (nextQuestion) {
      const firstQuestionMessage: ChatMessage = {
        sender: MessageSender.BOT,
        text: nextQuestion.facet.title
      };
      setChatHistory(prev => [...prev, firstQuestionMessage]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Note: processStateTransition added to dependencies implicitly by useCallback


  const handleSelectOption = (attribute: string, value: string) => {
    const currentSelectionsWithNewOption = { ...selectedFacets, [attribute]: value };

    // When selecting an option, pass the current temp facets from state
    const { nextQuestion } = processStateTransition(currentSelectionsWithNewOption, tempExtractedFacets);

    if (nextQuestion) {
      let questionText = nextQuestion.facet.title;
      if (nextQuestion.facet.attribute === 'largura') {
        questionText = "Escolha uma largura nas opções em roxo.";
      }
      const questionMessage: ChatMessage = { sender: MessageSender.BOT, text: questionText };
      setChatHistory(prev => [...prev, questionMessage]);
    }
  };

  const handleSendMessage = async (message: string) => {
    const userMessage: ChatMessage = { sender: MessageSender.USER, text: message };
    setChatHistory(prev => [...prev, userMessage]);

    // --- Attempt to match input to current question options (deterministic match) ---
    if (currentQuestion) {
      const { facet, options } = currentQuestion;
      const normalizedMessage = message.trim().toLowerCase();
      const matchedOption = options.find(option => {
        // Check both the raw option value and its display label (if available)
        const label = facet.options.labelMap?.[option];
        return option.toLowerCase() === normalizedMessage || (label && label.toLowerCase() === normalizedMessage);
      });
      // If a direct match is found, treat it like clicking the option and skip AI
      if (matchedOption) {
        handleSelectOption(facet.attribute, matchedOption);
        return;
      }
    }

    // --- If no direct match, proceed to AI ---
    setIsLoadingAI(true);

    const availableFacets = productData.facets.filter(f => selectedFacets[f.attribute] === null);
    // Call the LIVE AI service
    const {
        knowledgeBaseAnswer,
        humanHandoffMessage,
        // extractedFacets here can be Record<string, string | null>
        extractedFacets,
        talkToHuman
    } = await getAIResponseAndFacets(message, availableFacets, filteredProducts);

    // --- START FIX [2025-10-24] ---
    // Combine temporary facets from previous state machine run with newly extracted ones from AI
    // The result might contain nulls: Record<string, string | null>
    const combinedTempFacets = { ...tempExtractedFacets, ...extractedFacets };

    // Filter out null values before passing to the state machine, which expects Record<string, string>
    const validFutureTempFacets: Record<string, string> = {};
    for (const key in combinedTempFacets) {
      // Use Object.prototype.hasOwnProperty.call for safer iteration
      if (Object.prototype.hasOwnProperty.call(combinedTempFacets, key) && combinedTempFacets[key] !== null) {
        // Type assertion is okay here because we explicitly checked for null
        validFutureTempFacets[key] = combinedTempFacets[key] as string;
      }
    }
    // --- END FIX ---


    // Run the state machine again with potentially new facets from AI, using the filtered object
    const { nextQuestion } = processStateTransition(selectedFacets, validFutureTempFacets);

    setIsLoadingAI(false);

    // --- Sequential Message Posting Logic ---
    const messageQueue: string[] = [];

    // 1. Add knowledge base answer (if AI provided one)
    if (knowledgeBaseAnswer) {
      messageQueue.push(knowledgeBaseAnswer);
    }

    // 2. Add the next deterministic question (if one exists now)
    if (nextQuestion) {
      let questionText = nextQuestion.facet.title;
      // Special handling for width question to be more user-friendly
      if (nextQuestion.facet.attribute === 'largura') {
        const larguraKeywords = ['largura', 'larg', 'medida', 'tamanho', ' cm', ' m', 'metro', 'centímetro'];
        const containsNumber = /\d/.test(message);
        const isLarguraQuery = larguraKeywords.some(keyword => message.toLowerCase().includes(keyword));
        if (containsNumber && isLarguraQuery) {
          questionText = "Escolha uma largura nas opções em roxo.";
        }
      }
      // Avoid posting the same question twice if KB answer was empty
      if (messageQueue.length === 0 || messageQueue[messageQueue.length - 1] !== questionText) {
          messageQueue.push(questionText);
      }
    }

    // 3. Add the human handoff message (if AI triggered it)
    if (talkToHuman && humanHandoffMessage) {
       // Avoid duplicate handoff message if already queued
       if (messageQueue.length === 0 || messageQueue[messageQueue.length - 1] !== humanHandoffMessage) {
          messageQueue.push(humanHandoffMessage);
       }
    }

    // --- Deliver messages with a delay ---
    if (messageQueue.length > 0) {
      const sendQueuedMessages = (index = 0) => {
        if (index >= messageQueue.length) return;

        const messageText = messageQueue[index];

        // Set the state to show the button just before posting the handoff message
        if (talkToHuman && messageText === humanHandoffMessage) {
          setShowTalkToHuman(true);
        }

        const botMessage: ChatMessage = { sender: MessageSender.BOT, text: messageText };
        setChatHistory(prev => [...prev, botMessage]);

        // Post next message after a short delay
        setTimeout(() => sendQueuedMessages(index + 1), 750);
      };
      sendQueuedMessages();
    } else if (!nextQuestion && !isFinished) {
        // Handle case where AI didn't provide an answer, didn't extract facets,
        // and there's no next question (e.g., confused AI state, or plain text fallback)
        const fallbackMessage: ChatMessage = { sender: MessageSender.BOT, text: "Não entendi bem. Poderia tentar descrever de outra forma ou escolher uma das opções?" };
        setChatHistory(prev => [...prev, fallbackMessage]);
    }
  };

  const handleBreadcrumbClick = (facetIndex: number) => {
    // Resetting to the beginning
    if (facetIndex === -1) {
      setShowTalkToHuman(false); // Hide WhatsApp button on reset
      setChatHistory([
        { sender: MessageSender.BOT, text: "Busca reiniciada. Vamos começar de novo!" }
      ]);

      // Recalculate state from initial facets
      const { nextQuestion } = processStateTransition(initialFacets, {}); // Initial temp is empty
      if (nextQuestion) {
           setChatHistory(prev => [...prev, { sender: MessageSender.BOT, text: nextQuestion.facet.title }]);
      }
      return; // Exit early
    }

    // Resetting to a specific previous facet
    const newSelectedFacets = { ...selectedFacets };
    // Clear selections for all facets *after* the clicked one
    for (let i = facetIndex + 1; i < productData.facets.length; i++) {
      const facetAttribute = productData.facets[i].attribute;
      newSelectedFacets[facetAttribute] = null;
    }

    // Recalculate state from the point of the clicked breadcrumb
    // Pass empty temp facets as we are rolling back deterministically
    processStateTransition(newSelectedFacets, {});
    // Note: We don't need to post a question here, processStateTransition handles it
  };

  const generateWhatsAppLink = useCallback(() => {
    let message = "Olá, gostaria de falar com um especialista sobre um produto com as seguintes características:";
    let hasFacets = false;

    const friendlyFacetTitles: Record<string, string> = {
      'categoria': 'Tipo',
      'sistema': 'Sistema',
      'persiana': 'Persiana',
      'persianaMotorizada': 'Automação',
      'material': 'Material',
      'largura': 'Largura',
      'folhasNumber': 'Nº de Folhas',
      'cor': 'Cor', // Added missing 'cor'
    };

    productData.facets.forEach(facet => {
      const value = selectedFacets[facet.attribute];
      if (value) {
        hasFacets = true;
        const labelMap = facet.options.labelMap || {};
        const breadcrumbMap = facet.options.breadcrumbLabelMap || {};

        let displayValue = breadcrumbMap[value] || labelMap[value] || value;

        // Custom formatting for specific attributes
        if (facet.attribute === 'largura') {
          displayValue = `${value.replace('-', ' a ')}m`;
        } else if (facet.attribute === 'folhasNumber') {
          displayValue = `${value} Folha(s)`;
        }

        const title = friendlyFacetTitles[facet.attribute] || facet.title; // Use friendly title or default
        message += `\n- ${title}: ${displayValue}`;
      }
    });

    if (!hasFacets) {
      message = "Olá, gostaria de falar com um especialista da Fábrica do Alumínio."; // Fallback message if no facets selected
    }

    const phone = "5511976810216"; // Hardcoded phone number
    return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(message)}`;
  }, [selectedFacets]); // Dependency: recalculate only if selectedFacets change

  const handleTalkToHumanClick = () => {
    const url = generateWhatsAppLink();
    window.open(url, '_blank', 'noopener,noreferrer'); // Open WhatsApp link in new tab
  };

  // Determine if we should show the product results view
  const showProductView = isFinished || (filteredProducts.length > 0 && currentQuestion === null);

  return (
    // Main container with dark background and flex column layout
    <div className="w-full h-full bg-gray-800 text-white shadow-2xl flex flex-col">
      {/* Header section */}
      <header className="flex justify-between items-center p-4 bg-[#14293D] border-b border-gray-700 flex-shrink-0">
        <div className="flex items-center">
          <img src="https://fabricadoaluminio.com.br/layout/favicon.ico" alt="Favicon da Fábrica do Alumínio" className="w-6 h-6 mr-3" />
          <h1 className="text-xl font-bold text-white">Especialista da Fábrica</h1>
        </div>
        {/* Close button */}
        <button
          onClick={onClose} // Calls the function passed down from ChatWidget
          className="p-1 rounded-full text-white/70 hover:bg-white/20 hover:text-white transition-colors"
          aria-label="Fechar assistente"
        >
          <CloseIcon />
        </button>
      </header>

      {/* Main content area (two panels) */}
      <div className="flex-grow flex flex-col md:flex-row min-h-0"> {/* min-h-0 prevents flexbox overflow */}
        {/* Left Panel: Breadcrumbs + Chat */}
        <div className="md:w-1/2 flex flex-col border-b md:border-b-0 md:border-r border-gray-700">
          <Breadcrumbs facets={productData.facets} selectedFacets={selectedFacets} onBreadcrumbClick={handleBreadcrumbClick} />
          <div className="flex-grow min-h-0"> {/* Child also needs min-h-0 for scrolling */}
            <ChatInterface
              messages={chatHistory}
              onSendMessage={handleSendMessage}
              isLoading={isLoadingAI}
              showTalkToHumanButton={showTalkToHuman}
              onTalkToHumanClick={handleTalkToHumanClick}
            />
          </div>
        </div>
        {/* Right Panel: Dynamic Content (Question or Results) */}
        <main className="md:w-1/2 flex flex-col">
          {showProductView ? (
            <ProductResult products={filteredProducts} />
          ) : currentQuestion ? (
            <FacetQuestion question={currentQuestion} onSelectOption={handleSelectOption} products={filteredProducts} />
          ) : (
            // Loading state (e.g., initial load or if calculation is slow)
            <div className="p-6 bg-gray-800 h-full flex items-center justify-center">
              <p className="text-gray-400">Carregando a próxima pergunta...</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

// Export the renamed component
export default ProductAdvisor;