import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/history.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

colors_decl = '''const CATEGORIES = ['安全', '缺失', '現場狀況', '材料到料', '其他'];

const CATEGORY_COLORS: Record<string, { bg: string, text: string, border: string }> = {
  '安全': { bg: '#2b3626', text: '#8bc371', border: '#405238' },
  '缺失': { bg: '#3d2626', text: '#e67373', border: '#5c3838' },
  '現場狀況': { bg: '#4a382c', text: '#e0b27a', border: '#a8733d' },
  '材料到料': { bg: '#26333d', text: '#73a7e6', border: '#384d5c' },
  '其他': { bg: '#302d2b', text: '#a39991', border: '#474340' },
  '全部': { bg: '#a8733d', text: '#fff', border: '#a8733d' }
};'''
code = code.replace("const CATEGORIES = ['安全', '缺失', '現場狀況', '材料到料', '其他'];", colors_decl)


old_filter = '''          {['全部', ...CATEGORIES].map(cat => (
            <TouchableOpacity
              key={cat}
              style={[styles.filterChip, selectedFilter === cat && styles.filterChipActive]}
              onPress={() => setSelectedFilter(cat)}
            >
              <Text style={[styles.filterChipText, selectedFilter === cat && styles.filterChipTextActive]}>{cat}</Text>
            </TouchableOpacity>
          ))}'''
new_filter = '''          {['全部', ...CATEGORIES].map(cat => {
            const isActive = selectedFilter === cat;
            const catColors = CATEGORY_COLORS[cat] || CATEGORY_COLORS['其他'];
            return (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.filterChip, 
                  isActive && { backgroundColor: catColors.bg, borderColor: catColors.border }
                ]}
                onPress={() => setSelectedFilter(cat)}
              >
                <Text style={[
                  styles.filterChipText, 
                  isActive && { color: catColors.text }
                ]}>{cat}</Text>
              </TouchableOpacity>
            )
          })}'''
code = code.replace(old_filter, new_filter)


old_list_badge = '''                  <View style={styles.listCardStatusBadge}>
                    <Text style={styles.listCardStatusText}>{item.category || '未分類'}</Text>
                  </View>'''
new_list_badge = '''                  <View style={[styles.listCardStatusBadge, { backgroundColor: (CATEGORY_COLORS[item.category || '安全'] || CATEGORY_COLORS['其他']).bg }]}>
                    <Text style={[styles.listCardStatusText, { color: (CATEGORY_COLORS[item.category || '安全'] || CATEGORY_COLORS['其他']).text }]}>{item.category || '未分類'}</Text>
                  </View>'''
code = code.replace(old_list_badge, new_list_badge)


old_cat_chip = '''                    {CATEGORIES.map(cat => {
                      const isActive = (item.category === cat) || (!item.category && cat === '安全');
                      return (
                        <TouchableOpacity
                          key={cat}
                          style={[styles.cardCatChip, isActive && styles.cardCatChipActive]}
                          onPress={() => updateReportCategory(item.id, cat)}
                        >
                          <Text style={[styles.cardCatChipText, isActive && styles.cardCatChipTextActive]}>{cat}</Text>
                        </TouchableOpacity>
                      );
                    })}'''
new_cat_chip = '''                    {CATEGORIES.map(cat => {
                      const isActive = (item.category === cat) || (!item.category && cat === '安全');
                      const catColors = CATEGORY_COLORS[cat] || CATEGORY_COLORS['其他'];
                      return (
                        <TouchableOpacity
                          key={cat}
                          style={[
                            styles.cardCatChip, 
                            isActive && { backgroundColor: catColors.bg, borderColor: catColors.border }
                          ]}
                          onPress={() => updateReportCategory(item.id, cat)}
                        >
                          <Text style={[
                            styles.cardCatChipText, 
                            isActive && { color: catColors.text }
                          ]}>{cat}</Text>
                        </TouchableOpacity>
                      );
                    })}'''
code = code.replace(old_cat_chip, new_cat_chip)


with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
