import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/history.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Add state viewMode
code = code.replace("  const [selectedFilter, setSelectedFilter] = useState<string>('全部');", "  const [selectedFilter, setSelectedFilter] = useState<string>('全部');
  const [viewMode, setViewMode] = useState<'detail' | 'list'>('detail');")

# Add viewModeContainer before FlatList
old_list = '''        </ScrollView>
      </View>

      <FlatList'''
new_list = '''        </ScrollView>
      </View>

      <View style={styles.viewModeContainer}>
        <TouchableOpacity
          style={[styles.viewModeBtn, viewMode === 'list' && styles.viewModeBtnActive]}
          onPress={() => setViewMode('list')}
        >
          <Ionicons name="list-outline" size={16} color={viewMode === 'list' ? '#f7f0e8' : '#a8733d'} style={{ marginRight: 4 }} />
          <Text style={[styles.viewModeBtnText, viewMode === 'list' && styles.viewModeBtnTextActive]}>清單顯示</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.viewModeBtn, viewMode === 'detail' && styles.viewModeBtnActive]}
          onPress={() => setViewMode('detail')}
        >
          <Ionicons name="albums-outline" size={16} color={viewMode === 'detail' ? '#f7f0e8' : '#a8733d'} style={{ marginRight: 4 }} />
          <Text style={[styles.viewModeBtnText, viewMode === 'detail' && styles.viewModeBtnTextActive]}>詳細顯示</Text>
        </TouchableOpacity>
      </View>

      <FlatList'''
code = code.replace(old_list, new_list)

# Update renderItem
old_render = '''        renderItem={({ item }) => (
          <View style={styles.card}>'''
new_render = '''        renderItem={({ item }) => {
          if (viewMode === 'list') {
            return (
              <View style={styles.listCard}>
                <View style={styles.listCardHeader}>
                  <View style={styles.listCardStatusBadge}>
                    <Text style={styles.listCardStatusText}>{item.category || '未分類'}</Text>
                  </View>
                  <Text style={styles.listCardDate}>{item.date || ''}</Text>
                </View>
                {(item.floorWorkItem || item.workItem || item.description) && (
                  <Text style={styles.listCardDesc} numberOfLines={3}>
                    {[item.floorWorkItem, item.workItem, item.description].filter(Boolean).join(' ')}
                  </Text>
                )}
              </View>
            );
          }
          return (
          <View style={styles.card}>'''
code = code.replace(old_render, new_render)

# Close renderItem function block
old_render_end = '''              </View>
            </View>
          </View>
        )}
      />'''
new_render_end = '''              </View>
            </View>
          </View>
          );
        }}
      />'''
code = code.replace(old_render_end, new_render_end)

# Append styles
styles_to_append = '''  viewModeContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 8,
    gap: 8,
  },
  viewModeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    backgroundColor: '#2a1f18',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#4a382c',
  },
  viewModeBtnActive: {
    backgroundColor: '#8a6a4a',
    borderColor: '#a8733d',
  },
  viewModeBtnText: {
    color: '#a8733d',
    fontSize: 14,
    fontWeight: '600',
  },
  viewModeBtnTextActive: {
    color: '#f7f0e8',
  },
  listCard: {
    backgroundColor: '#2a1f18',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#4a382c',
  },
  listCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  listCardStatusBadge: {
    backgroundColor: '#4a382c',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 8,
  },
  listCardStatusText: {
    color: '#e0b27a',
    fontSize: 12,
    fontWeight: '700',
  },
  listCardDate: {
    color: '#a39281',
    fontSize: 12,
  },
  listCardDesc: {
    color: '#f7f0e8',
    fontSize: 14,
    lineHeight: 20,
  },
});
'''
code = code.replace("});", styles_to_append)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
