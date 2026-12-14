import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { AI_CHAT_MODEL } from '@/constants/ai-model';

interface GlobalContextType {
  settingsStatus: 'loading' | 'ready' | 'error';
  selectedModel: string;
  userVocabulary: string;
  setUserVocabulary: (vocab: string) => void;
}

const GlobalContext = createContext<GlobalContextType | undefined>(undefined);

export const GlobalProvider = ({ children }: { children: React.ReactNode }) => {
  const [userVocabulary, setVocab] = useState('');
  const [settingsStatus, setSettingsStatus] = useState<GlobalContextType['settingsStatus']>('loading');

  useEffect(() => {
    AsyncStorage.getItem('@user_vocabulary').then((vocabVal) => {
      if (vocabVal) setVocab(vocabVal);
      setSettingsStatus('ready');
    }).catch(() => setSettingsStatus('error'));
  }, []);

  const setUserVocabulary = (vocab: string) => {
    setVocab(vocab);
    AsyncStorage.setItem('@user_vocabulary', vocab).catch(() => {});
  };

  return (
    <GlobalContext.Provider value={{ settingsStatus, selectedModel: AI_CHAT_MODEL, userVocabulary, setUserVocabulary }}>
      {children}
    </GlobalContext.Provider>
  );
};

export const useGlobalContext = () => {
  const ctx = useContext(GlobalContext);
  if (!ctx) throw new Error('useGlobalContext must be used within GlobalProvider');
  return ctx;
};
