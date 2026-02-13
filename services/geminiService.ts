import { Type } from "@google/genai";
import { CallAnalysis, CompanyKnowledge, LeadType, RelationshipType } from "../types";

const fileToBase64 = (file: File | Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = (error) => reject(error);
  });
};

async function withRetry<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    const isInternalError = err.message?.includes('500') || err.status === 500 || (err.error && err.error.code === 500);
    if (retries > 0 && isInternalError) {
      const delay = (4 - retries) * 2000;
      console.warn(`API 500 error, retrying in ${delay}ms... (${retries} attempts left)`);
      await new Promise(r => setTimeout(r, delay));
      return withRetry(fn, retries - 1);
    }
    throw err;
  }
}

/**
 * Converts a PDF file into a structured JSON knowledge base.
 */
export const convertPdfToKnowledgeJson = async (pdfBase64: string): Promise<CompanyKnowledge> => {
  const response = await fetch("/api/gemini", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gemini-2.5-flash",
      contents: {
        parts: [
          { inlineData: { mimeType: "application/pdf", data: pdfBase64 } },
          { text: `Extract all company knowledge from this PDF (company overview, programs, therapies, products, plans, pricing, rules, SOPs, guidelines, FAQs, objections, compliance).
                Convert everything into well-structured, hierarchical JSON.
                Rules:
                Capture every detail present.
                Preserve section structure.
                Infer clear JSON keys (no fixed schema).
                Use nested objects/arrays.
                Do not summarize or invent content.
                Output:
                Valid JSON only
                Task:
                Create a complete JSON knowledge base for automated sales call comparison.
        ` }
        ]
      },
      config: { responseMimeType: "application/json" }
    }),
  });

  if (!response.ok) {
    const error: any = new Error(`Gemini API error: ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const result = await response.json();
  const data = JSON.parse(result.text || "{}");
  return {
    ...data,
    rules: data.rules || [],
    sops: data.sops || [],
    scripts: data.scripts || [],
    guidelines: data.guidelines || [],
    pricing: data.pricing || {},
    objectionHandling: data.objectionHandling || [],
    id: crypto.randomUUID(),
    updatedAt: new Date()
  };
};

export const analyzeAudioCall = async (
  audioFile: File, 
  agentName: string, 
  clientMetadata: { 
    name: string; 
    phone: string; 
    concern: string;
    leadType: LeadType;
    relationshipType: RelationshipType;
  },
  knowledgeJson?: CompanyKnowledge, 
  additionalInstructions?: string,
  onStatusUpdate?: (status: string) => void
): Promise<CallAnalysis> => {
  try {
    const base64Audio = await fileToBase64(audioFile);

    if (onStatusUpdate) onStatusUpdate("Detecting speech & behavioral cues...");
    
    let mimeType = audioFile.type;
    const ext = audioFile.name.split('.').pop()?.toLowerCase();
    const typeMap: Record<string, string> = {
      'mp3': 'audio/mpeg', 'wav': 'audio/wav', 'm4a': 'audio/mp4', 'mp4': 'video/mp4', 'mpeg': 'video/mpeg',
      'mpg': 'video/mpeg', 'aac': 'audio/aac', 'flac': 'audio/flac', 'wma': 'audio/x-ms-wma', 'webm': 'audio/webm'
    };

    if (ext && typeMap[ext]) {
      mimeType = typeMap[ext];
    } else if (!mimeType || mimeType === '' || mimeType === 'application/octet-stream') {
      mimeType = 'audio/mpeg'; 
    }

    let audioAnalysisResponse: { text?: string };
    try {
      audioAnalysisResponse = await withRetry(async () => {
        const response = await fetch("/api/gemini", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "gemini-3-flash-preview",
            contents: {
              parts: [
                { inlineData: { mimeType: mimeType, data: base64Audio } },
                { text: `Analyze this sales call between Responder: ${agentName} and a Client (Hindi, English, or Gujarati).
              
              GOAL: 
              1.Extract each conversation of both parties, don't miss any.
              2. Extract a high-fidelity transcript in English, Hinglish or Gujlish.
              3. Identify if the responder addresses the client by name.
              4. If found, capture that name for the 'clientName' field.
              
              Return JSON matching the schema.` }
              ]
            },
            config: { 
              responseMimeType: "application/json", 
              temperature: 0.1,
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  clientName: { type: Type.STRING, description: "Extracted client name or 'Client'" },
                  rawTranscript: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        speaker: { type: Type.STRING, description: '"Responder" or "Client"' },
                        timestamp: { type: Type.STRING },
                        text: { type: Type.STRING },
                        review: { type: Type.STRING }
                      },
                      required: ['speaker', 'timestamp', 'text']
                    }
                  }
                },
                required: ['rawTranscript']
              }
            }
          }),
        });

        if (!response.ok) {
          const error: any = new Error(`Gemini API error: ${response.status}`);
          error.status = response.status;
          throw error;
        }

        const result = await response.json();
        return { text: result.text };
      });
    } catch (apiErr: any) {
      throw new Error(`Speech analysis failed. ${apiErr.message}`);
    }

    const audioMetadata = JSON.parse(audioAnalysisResponse.text || "{}");
    if (!audioMetadata.rawTranscript) throw new Error("No conversation detected.");

    if (onStatusUpdate) onStatusUpdate("Auditing against knowledge base...");

    const auditPrompt = `
      ROLE: CRITICAL SALES AUDITOR. 
      Auditing ${agentName} (Responder) performance with client ${audioMetadata.clientName || 'Client'}.
      
      CONTEXT:
      - Lead Type: ${clientMetadata.leadType} (NEW_LEAD: No prior company knowledge. OLD_LEAD: Prior interaction, aware of services.)
      - Relationship Type: ${clientMetadata.relationshipType} (LEAD: Potential client. CLIENT: Existing customer.)
      
      CRITICAL SCORING RULES:
      - If OLD_LEAD or CLIENT: DO NOT penalize for missing company overview, generic service explanations, or basic discovery questions if they seem redundant given the context.
      - If NEW_LEAD: Apply full standard criteria (overview, discovery, company intro).
      - Adjust 'conversionScore' and 'compliance' expectations based on these flags. A responder handling an existing client should focus on specific needs/upgrades rather than basics.
      
      TRANSCRIPT:
      ${JSON.stringify(audioMetadata.rawTranscript)}

      COMPANY KNOWLEDGE (JSON):
      ${knowledgeJson ? JSON.stringify(knowledgeJson) : "No specific SOP provided."}

      ${additionalInstructions ? `ADMIN RULES: ${additionalInstructions}` : ""}

      Return JSON Report:
      {
        "clientName": "${audioMetadata.clientName || 'Client'}",
        "conversionScore": number (0-100),
        "summary": "Direct, blunt assessment",
        "sentiment": { "client": "Positive|Neutral|Negative", "responder": "Professional|Passive|Aggressive" },
        "metrics": { 
          "politenessScore": number, 
          "activeListeningScore": number, 
          "productKnowledgeScore": number, 
          "empathyScore": number, 
          "clarityScore": number,
          "persuasionScore": number
        },
        "compliance": { 
          "dmVerified": boolean,
          "needDiscovery": boolean,
          "priceAdherence": boolean,
          "objectionHandled": boolean,
          "hardCloseAttempted": boolean
        },
        "transcript": [
          { 
            "speaker": "Responder"|"Client", 
            "text": "string", 
            "timestamp": "MM:SS", 
            "sentiment": "positive"|"neutral"|"negative", 
            "review": "OneWord" 
          }
        ],
        "feedback": {
          "strengths": ["list"],
          "weaknesses": ["list of failures"],
          "missedOpportunities": ["max-3, specific points where ${agentName} missed a chance to connect or close"],
          "actionableSteps": [{ 
            "timestamp": "MM:SS", 
            "issue": "Specific error", 
            "suggestion": "Harsh command for imrovement", 
            "category": "Knowledge"|"Tone"|"Sales Skill", 
            "priority": "High"|"Medium" 
          }]
        }
      }
    `;

    const auditResponse = await fetch("/api/gemini", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gemini-3-pro-preview",
        contents: { parts: [{ text: auditPrompt }] },
        config: { responseMimeType: "application/json", temperature: 0 }
      }),
    });

    if (!auditResponse.ok) {
      const error: any = new Error(`Gemini API error: ${auditResponse.status}`);
      error.status = auditResponse.status;
      throw error;
    }

    const auditResultRaw = await auditResponse.json();
    const parsed = JSON.parse(auditResultRaw.text || "{}");
    
    const auditResult: CallAnalysis = {
      ...parsed,
      transcript: parsed.transcript || audioMetadata.rawTranscript || [],
      feedback: {
        strengths: parsed.feedback?.strengths || [],
        weaknesses: parsed.feedback?.weaknesses || [],
        actionableSteps: parsed.feedback?.actionableSteps || [],
        missedOpportunities: parsed.feedback?.missedOpportunities || [],
      },
      compliance: parsed.compliance || {
        dmVerified: false,
        needDiscovery: false,
        priceAdherence: false,
        objectionHandled: false,
        hardCloseAttempted: false
      },
      metrics: parsed.metrics || {
        politenessScore: 0,
        activeListeningScore: 0,
        productKnowledgeScore: 0
      },
      sentiment: parsed.sentiment || {
        client: 'Neutral',
        responder: 'Professional'
      },
      id: crypto.randomUUID(),
      uploadDate: new Date().toLocaleDateString(),
      agentName: agentName,
      clientName: clientMetadata.name || parsed.clientName || audioMetadata.clientName || 'Client',
      clientPhone: clientMetadata.phone,
      clientConcern: clientMetadata.concern,
      createdAt: new Date(),
    };

    return auditResult;
  } catch (error: any) {
    throw error;
  }
};