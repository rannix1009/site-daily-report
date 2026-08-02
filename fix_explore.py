import re

with open('app/(tabs)/explore.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

start_idx = content.find('<View style={styles.flowBlock}>')
end_idx = content.find('<View style={{ height: 24 }} />')

if start_idx == -1 or end_idx == -1:
    print("Could not find bounds")
    exit(1)

replacement = """<View style={styles.flowBlock}>
            {sortCategories(siteCategories).map((cat) => {
              if (cat.role === 'project') {
                if (projectPresets.length === 0) return null;
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '專案名稱'}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={isCatBodyShown(cat) ? '收合專案名稱' : '展開專案名稱'}
                      >
                        <Ionicons
                          name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={isCatBodyShown(cat) ? '#e0b27a' : '#6b5744'}
                        />
                      </TouchableOpacity>
                    </View>
                    {isCatBodyShown(cat) && (
                      <View style={styles.chipRow}>
                        {projectPresets.map((name) => {
                          const active = projectName === name;
                          return (
                            <TouchableOpacity
                              key={name}
                              style={[styles.presetButton, active && styles.presetButtonActive]}
                              onPress={() => setProjectName(name)}
                            >
                              <Text style={[styles.presetButtonText, active && styles.presetButtonTextActive]}>
                                {name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              }

              if (cat.role === 'building') {
                if (buildingPresets.length === 0) return null;
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '棟別'}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={isCatBodyShown(cat) ? '收合棟別選項' : '展開棟別選項'}
                      >
                        <Ionicons
                          name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={isCatBodyShown(cat) ? '#e0b27a' : '#6b5744'}
                        />
                      </TouchableOpacity>
                    </View>
                    {isCatBodyShown(cat) && (
                      <View style={styles.chipRow}>
                        {buildingPresets.map((building) => (
                          <TouchableOpacity
                            key={building}
                            style={[styles.presetButton, currentBuilding === building && styles.presetButtonActive]}
                            onPress={() => selectBuilding(building)}
                          >
                            <Text style={[styles.presetButtonText, currentBuilding === building && styles.presetButtonTextActive]}>
                              {building}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                );
              }

              if (cat.kind === 'floor') {
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '樓層'}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={isCatBodyShown(cat) ? '收合樓層' : '展開樓層'}
                      >
                        <Ionicons
                          name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={isCatBodyShown(cat) ? '#e0b27a' : '#6b5744'}
                        />
                      </TouchableOpacity>
                    </View>
                    {isCatBodyShown(cat) && (
                      <>
                        <View style={styles.floorInputRow}>
                          <TextInput
                            style={styles.floorInput}
                            placeholder="F"
                            placeholderTextColor="#9a8778"
                            value={floorNumber}
                            onChangeText={(t) => setFloorAndSync(t)}
                            keyboardType="numeric"
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                          />
                          <Text style={styles.floorUnitLabel}>F</Text>
                          <TouchableOpacity style={styles.floorAdjustButton} onPress={() => setFloorAndSync(Math.max(1, (parseInt(floorNumber) || 1) - 5))}>
                            <Text style={styles.floorAdjustButtonText}>-5</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.floorAdjustButton} onPress={() => setFloorAndSync(Math.max(1, (parseInt(floorNumber) || 1) - 1))}>
                            <Text style={styles.floorAdjustButtonText}>-1</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.floorAdjustButton} onPress={() => setFloorAndSync(Math.min(50, (parseInt(floorNumber) || 0) + 1))}>
                            <Text style={styles.floorAdjustButtonText}>+1</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.floorAdjustButton} onPress={() => setFloorAndSync(Math.min(50, (parseInt(floorNumber) || 0) + 5))}>
                            <Text style={styles.floorAdjustButtonText}>+5</Text>
                          </TouchableOpacity>
                        </View>
                        <FloorSlider
                          value={parseInt(floorNumber || '1', 10) || 1}
                          onCommit={(v) => setFloorAndSync(v)}
                        />
                      </>
                    )}
                  </View>
                );
              }

              if (cat.kind === 'materialCode') {
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '材料編號'}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={isCatBodyShown(cat) ? '收合材料編號' : '展開材料編號'}
                      >
                        <Ionicons
                          name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={isCatBodyShown(cat) ? '#e0b27a' : '#6b5744'}
                        />
                      </TouchableOpacity>
                    </View>
                    {isCatBodyShown(cat) && (
                      <>
                        <View style={styles.codeKindRow}>
                          {(['embed', 'secondary', 'unit'] as MaterialCodeKind[]).map((k) => {
                            const active = codeKind === k;
                            return (
                              <TouchableOpacity
                                key={k}
                                style={[styles.codeKindChip, active && styles.codeKindChipActive]}
                                onPress={() => setCodeKind(k)}
                              >
                                <Text style={[styles.codeKindChipText, active && styles.codeKindChipTextActive]}>
                                  {MATERIAL_CODE_META[k].label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        <View style={styles.codeModeRow}>
                          <TouchableOpacity
                            style={[styles.codeModeChip, codeRangeMode === 'single' && styles.codeModeChipActive]}
                            onPress={() => setCodeRangeModeSafe('single')}
                          >
                            <Text style={[styles.codeModeChipText, codeRangeMode === 'single' && styles.codeModeChipTextActive]}>
                              單號
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.codeModeChip, codeRangeMode === 'range' && styles.codeModeChipActive]}
                            onPress={() => setCodeRangeModeSafe('range')}
                          >
                            <Text style={[styles.codeModeChipText, codeRangeMode === 'range' && styles.codeModeChipTextActive]}>
                              區間
                            </Text>
                          </TouchableOpacity>
                        </View>

                        {(codeKind === 'embed' || codeKind === 'secondary') && (
                          <View style={styles.codeControls}>
                            <CodeStepper
                              label={codeRangeMode === 'single' ? '編號' : '起'}
                              value={mlStart}
                              min={1}
                              max={MATERIAL_CODE_META[codeKind].max}
                              formatDisplay={(n) =>
                                `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`
                              }
                              onDelta={nudgeMlStart}
                              onCommit={setMlStartSafe}
                            />
                            {codeRangeMode === 'range' && (
                              <CodeStepper
                                label="迄"
                                value={mlEnd}
                                min={1}
                                max={MATERIAL_CODE_META[codeKind].max}
                                formatDisplay={(n) =>
                                  `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`
                                }
                                onDelta={nudgeMlEnd}
                                onCommit={setMlEnd}
                              />
                            )}
                          </View>
                        )}

                        {codeKind === 'unit' && (
                          <View style={styles.codeControls}>
                            <View style={styles.codeRangeRow}>
                              <Text style={styles.codeMiniLabel}>方位</Text>
                              {UNIT_DIRS.map((d) => {
                                const active = unitDir === d;
                                return (
                                  <TouchableOpacity
                                    key={d}
                                    style={[styles.unitDirChip, active && styles.unitDirChipActive]}
                                    onPress={() => setUnitDir(d)}
                                  >
                                    <Text style={[styles.unitDirChipText, active && styles.unitDirChipTextActive]}>
                                      {d}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                              <Text style={styles.codeHint}>
                                {floorNumber ? `樓層 ${floorNumber}F` : '需先設樓層'}
                              </Text>
                            </View>
                            <CodeStepper
                              label={codeRangeMode === 'single' ? '序號' : '起號'}
                              value={unitStart}
                              min={1}
                              max={99}
                              formatDisplay={(n) => pad2(clampNum(n, 1, 99))}
                              onDelta={nudgeUnitStart}
                              onCommit={setUnitStartSafe}
                            />
                            {codeRangeMode === 'range' && (
                              <CodeStepper
                                label="迄號"
                                value={unitEnd}
                                min={1}
                                max={99}
                                formatDisplay={(n) => pad2(clampNum(n, 1, 99))}
                                onDelta={nudgeUnitEnd}
                                onCommit={setUnitEnd}
                              />
                            )}
                          </View>
                        )}
                        
                        <View style={styles.codePreviewRow}>
                          <Text style={styles.codePreviewText} numberOfLines={2}>
                            {materialCodePreview ? `預覽 ${materialCodePreview}` : '預覽：—'}
                          </Text>
                          <TouchableOpacity
                            style={[
                              styles.codeAppendBtn,
                              (!materialCodePreview || isSubmitting) && styles.codeAppendBtnDisabled,
                            ]}
                            onPress={appendMaterialCodePreview}
                            disabled={!materialCodePreview || isSubmitting}
                          >
                            <Text style={styles.codeAppendBtnText}>帶入工項</Text>
                          </TouchableOpacity>
                        </View>
                      </>
                    )}
                  </View>
                );
              }

              if (cat.kind === 'preset' && cat.role !== 'project' && cat.role !== 'building' && cat.role !== 'embedType') {
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={isCatBodyShown(cat) ? `收合${cat.title}` : `展開${cat.title}`}
                      >
                        <Ionicons
                          name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={isCatBodyShown(cat) ? '#e0b27a' : '#6b5744'}
                        />
                      </TouchableOpacity>
                    </View>
                    {isCatBodyShown(cat) && (
                      <View style={styles.chipRow}>
                        {cat.items.length === 0 ? (
                          <Text style={styles.floorHint}>尚無選項</Text>
                        ) : (
                          cat.items.map((item) => (
                            <TouchableOpacity
                              key={`${cat.id}_${item}`}
                              style={[styles.presetButton, cat.color ? { borderColor: cat.color } : null]}
                              onPress={() => appendToFloorWorkItem(item)}
                            >
                              <Text style={styles.presetButtonText}>{item}</Text>
                            </TouchableOpacity>
                          ))
                        )}
                      </View>
                    )}
                  </View>
                );
              }

              return null;
            })}
          </View>
"""

new_content = content[:start_idx] + replacement + content[end_idx:]

with open('app/(tabs)/explore.tsx', 'w', encoding='utf-8') as f:
    f.write(new_content)

print("Done")
