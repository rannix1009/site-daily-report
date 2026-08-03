import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Imports
imports = """import { DailyReportForm } from '@/components/DailyReportForm';"""
new_imports = """import { DailyReportForm } from '@/components/DailyReportForm';
import HtmlWebViewForm from './HtmlWebViewForm';
import { inspectionFormPrintHtml, measurementPhotoLayoutHtml, coordElevTableGenHtml } from '@/lib/htmlAssets';"""
code = code.replace(imports, new_imports)

# 2. activeView Type
active_view_str = """const [activeView, setActiveView] = useState<'list' | 'elevator' | 'inspection' | 'entryExit' | 'dailyReport'>('list');"""
new_active_view_str = """const [activeView, setActiveView] = useState<'list' | 'elevator' | 'inspection' | 'entryExit' | 'dailyReport' | 'inspectionFormPrint' | 'measurementPhotoLayout' | 'coordElevTableGen'>('list');"""
code = code.replace(active_view_str, new_active_view_str)

# 3. List elements
list_card_str = """<FormListCard
          title="每日工作日誌"
          subtitle="各廠商每日出工人數及機具填報"
          icon="document-text"
          onPress={() => setActiveView('dailyReport')}
        />"""
new_list_card_str = list_card_str + """

        <FormListCard
          title="各項查驗表格列印"
          subtitle="產生表單供列印"
          icon="print"
          onPress={() => setActiveView('inspectionFormPrint')}
        />
        <FormListCard
          title="測量查驗照片排版"
          subtitle="查驗照片快速排版生成"
          icon="images"
          onPress={() => setActiveView('measurementPhotoLayout')}
        />
        <FormListCard
          title="座標/高程表格生成"
          subtitle="座標與高程查驗表生成"
          icon="grid"
          onPress={() => setActiveView('coordElevTableGen')}
        />"""
code = code.replace(list_card_str, new_list_card_str)

# 4. Render block routing
render_block_str = """  if (activeView === 'inspection') {
    return <InspectionPhotoForm onBack={() => setActiveView('list')} />;
  }"""
new_render_block_str = render_block_str + """

  if (activeView === 'inspectionFormPrint') {
    return <HtmlWebViewForm title="各項查驗表格列印" htmlSource={inspectionFormPrintHtml} onBack={() => setActiveView('list')} />;
  }
  if (activeView === 'measurementPhotoLayout') {
    return <HtmlWebViewForm title="測量查驗照片排版" htmlSource={measurementPhotoLayoutHtml} onBack={() => setActiveView('list')} />;
  }
  if (activeView === 'coordElevTableGen') {
    return <HtmlWebViewForm title="座標/高程表格生成" htmlSource={coordElevTableGenHtml} onBack={() => setActiveView('list')} />;
  }"""
code = code.replace(render_block_str, new_render_block_str)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
