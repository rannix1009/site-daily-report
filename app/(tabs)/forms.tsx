import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';

import { FormTemplateLibrary } from '@/components/FormTemplateLibrary';
import { useIosBottomInset } from '@/components/ios/IosNavBar';
import PdfTemplateWorkspace, { type PdfTemplateSelection } from '@/components/PdfTemplateWorkspace';
import { ProGate } from '@/components/pro-gate';

/**
 * 自訂表單：使用者自己匯入的表單（PDF、Word、照片），框好欄位後填寫、輸出 PDF。
 * 清單在 FormTemplateLibrary，匯入、編輯欄位和填寫都在 PdfTemplateWorkspace。
 */
function FormsScreen() {
  const bottomInset = useIosBottomInset(24);
  const [activeView, setActiveView] = useState<'list' | 'pdfTemplates' | 'savedPdf'>('list');
  const [pdfSelection, setPdfSelection] = useState<PdfTemplateSelection>();

  // 從別的分頁回來時回到清單
  useFocusEffect(useCallback(() => { setActiveView('list'); }, []));

  if (activeView !== 'list') {
    return <PdfTemplateWorkspace
      selection={activeView === 'savedPdf' ? pdfSelection : undefined} onBack={() => setActiveView('list')} />;
  }

  return (
    <FormTemplateLibrary bottomInset={bottomInset}
      onImport={() => setActiveView('pdfTemplates')}
      onOpen={row => {
        setPdfSelection({ id: row.id, mode: 'filler' });
        setActiveView('savedPdf');
      }}
      onEdit={id => {
        setPdfSelection({ id, mode: 'editor' });
        setActiveView('savedPdf');
      }}
    />
  );
}

/** 專業版功能：免費版會看到說明和「了解專業版」 */
export default function FormsScreenRoute() {
  return <ProGate feature="forms"><FormsScreen /></ProGate>;
}
