import { CallAnalysis, KnowledgeBase, User, UserRole } from '../types';

const STORAGE_KEYS = {
  INSTRUCTIONS: 'sales_convert_instructions',
  KB_LIST: 'sales_convert_kb_list',
  // PROFILES, ACTIVE_UID, HISTORY are removed as these are now managed by Firebase Firestore
};

// userProfileManager, saveCallAnalysis, and getRecentAnalyses are removed
// as user authentication, profiles, and call history are now handled by Firebase Auth and Firestore.

export const saveAdminInstructions = (instructions: string) => {
  localStorage.setItem(STORAGE_KEYS.INSTRUCTIONS, instructions);
};

export const getAdminInstructions = (): string => {
  return localStorage.getItem(STORAGE_KEYS.INSTRUCTIONS) || '';
};

export const saveKnowledgeBaseList = (kbList: KnowledgeBase[]) => {
  localStorage.setItem(STORAGE_KEYS.KB_LIST, JSON.stringify(kbList));
};

export const getKnowledgeBaseList = (): KnowledgeBase[] => {
  const kb = localStorage.getItem(STORAGE_KEYS.KB_LIST);
  return kb ? JSON.parse(kb) : [];
};

export const addKnowledgeBaseFile = (kb: KnowledgeBase) => {
  const list = getKnowledgeBaseList();
  list.push(kb);
  saveKnowledgeBaseList(list);
};

export const removeKnowledgeBaseFile = (id: string) => {
  const list = getKnowledgeBaseList();
  const filtered = list.filter(item => item.id !== id);
  saveKnowledgeBaseList(filtered);
};
