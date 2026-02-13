import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc, 
  collection, 
  query, 
  where, 
  getDocs, 
  orderBy, 
  limit,
  deleteDoc, 
  serverTimestamp, 
  updateDoc, 
  QueryDocumentSnapshot, 
  SnapshotOptions 
} from "firebase/firestore";
import { CompanyKnowledge } from "../types";

const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY || "AIzaSyCl4n50zEBlH6QhSnqA6OCLVeLyVDjt6Bs",
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || "callsense-72286.firebaseapp.com",
  projectId: process.env.FIREBASE_PROJECT_ID || "callsense-72286",
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "callsense-72286.firebasestorage.app",
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "340658394676",
  appId: process.env.FIREBASE_APP_ID || "1:340658394676:web:8336b6f6ad5c2807051c61",
  measurementId: process.env.FIREBASE_MEASUREMENT_ID || "G-5LP9808RBZ"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  doc,
  setDoc,
  getDoc,
  collection,
  query,
  where,
  getDocs,
  orderBy,
  deleteDoc,
  serverTimestamp,
};

export const saveCompanyKnowledge = async (knowledge: CompanyKnowledge) => {
  const kbRef = doc(db, 'settings', 'companyKnowledge');
  await setDoc(kbRef, {
    ...knowledge,
    updatedAt: serverTimestamp()
  });
};

export const saveResponderFeedback = async (responderId: string, feedbackText: string) => {
  const feedbackRef = doc(collection(db, 'responderFeedback'));
  await setDoc(feedbackRef, {
    responderId,
    feedbackText,
    createdAt: serverTimestamp()
  });
};

export const getCompanyKnowledge = async (): Promise<CompanyKnowledge | null> => {
  const kbRef = doc(db, 'settings', 'companyKnowledge');
  const snap = await getDoc(kbRef);
  if (snap.exists()) {
    return snap.data() as CompanyKnowledge;
  }
  return null;
};

export const updateCallReportDeletedStatus = async (userId: string, reportId: string, status: boolean) => {
  const reportRef = doc(db, 'callReports', reportId); 
  await updateDoc(reportRef, {
    deletedByResponder: status,
    updatedAt: serverTimestamp()
  });
};

export const callAnalysisConverter = {
  toFirestore: (analysis: any) => {
    return {
      ...analysis,
      agentId: analysis.agentId,
      agentName: analysis.agentName,
      createdAt: analysis.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
      deletedByResponder: analysis.deletedByResponder || false,
    };
  },
  fromFirestore: (snapshot: QueryDocumentSnapshot, options: SnapshotOptions) => {
    const data = snapshot.data(options);
    const complianceData = data.compliance || {};
    const feedbackData = data.feedback || {};

    let createdAtDate: Date;
    if (data.createdAt && typeof data.createdAt.toDate === 'function') {
      createdAtDate = data.createdAt.toDate();
    } else if (data.uploadDate) {
      createdAtDate = new Date(data.uploadDate); 
    } else {
      createdAtDate = new Date(0);
    }

    return {
      id: snapshot.id,
      uploadDate: data.uploadDate,
      agentId: data.agentId || '',
      agentName: data.agentName || 'Unknown Agent',
      clientName: data.clientName,
      clientPhone: data.clientPhone || '',
      clientConcern: data.clientConcern || '',
      duration: data.duration,
      conversionScore: data.conversionScore,
      summary: data.summary,
      sentiment: data.sentiment,
      metrics: data.metrics,
      compliance: {
        dmVerified: complianceData.dmVerified || false,
        needDiscovery: complianceData.needDiscovery || false,
        priceAdherence: complianceData.priceAdherence || false,
        objectionHandled: complianceData.objectionHandled || false,
        hardCloseAttempted: complianceData.hardCloseAttempted || false,
      },
      transcript: data.transcript || [],
      feedback: {
        strengths: feedbackData.strengths || [],
        weaknesses: feedbackData.weaknesses || [],
        actionableSteps: feedbackData.actionableSteps || [],
        missedOpportunities: feedbackData.missedOpportunities || [],
      },
      deletedByResponder: data.deletedByResponder || false,
      createdAt: createdAtDate,
    };
  }
};