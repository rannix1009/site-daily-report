import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useState } from 'react';

interface GlobalContextType {
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  userVocabulary: string;
  setUserVocabulary: (vocab: string) => void;
}

const GlobalContext = createContext<GlobalContextType | undefined>(undefined);

export const GlobalProvider = ({ children }: { children: React.ReactNode }) => {
  const [selectedModel, setModel] = useState('gpt-5.6-luna');
  const [userVocabulary, setVocab] = useState('');

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem('@global_ai_model'),
      AsyncStorage.getItem('@user_vocabulary')
    ]).then(([modelVal, vocabVal]) => {
      if (modelVal) setModel(modelVal);
      if (vocabVal) setVocab(vocabVal);
    });
  }, []);

  const setSelectedModel = (model: string) => {
    setModel(model);
    AsyncStorage.setItem('@global_ai_model', model).catch(() => {});
  };

  const setUserVocabulary = (vocab: string) => {
    setVocab(vocab);
    AsyncStorage.setItem('@user_vocabulary', vocab).catch(() => {});
  };

  return (
    <GlobalContext.Provider value={{ selectedModel, setSelectedModel, userVocabulary, setUserVocabulary }}>
      {children}
    </GlobalContext.Provider>
  );
};

export const useGlobalContext = () => {
  const ctx = useContext(GlobalContext);
  if (!ctx) throw new Error('useGlobalContext must be used within GlobalProvider');
  return ctx;
};
