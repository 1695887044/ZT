<template>
  <div class="me-editor-root" :class="{ 'me-focus': focusMode }" :data-panel="panel">
    <CadImport v-if="cadOpen && active" :current-count="modelValue.length" :dirty="dirty" :create-project="createDrawingProject"
      @close="cadOpen = false" @apply="applyCad" />
    <div class="workbar" aria-label="地图工具">
      <button class="btn small" :aria-pressed="panel==='tools'" data-show-tools @click="togglePanel('tools')">轨道库</button>
      <select aria-label="切换编辑线路" :value="activeLine.id" @change="selectLine($event.target.value)">
        <option v-for="line in editLines" :key="line.id" :value="line.id">{{ line.name }} · {{ line.plateId==='friction' ? '摩擦板':'齿轮齿条板' }}</option>
      </select>
      <button class="btn small ghost" data-show-files :aria-pressed="panel==='files'" @click="togglePanel('files')">文件与示例</button>
      <button class="btn small ghost" data-open-cad @click="openCad">导入 CAD</button>
      <button class="btn small ghost" data-open-survey title="学习功能：用示例轨道练习巡线，不用于正式底图绑卡" @click="emit('navigate','survey')">巡线建图</button>
      <button class="btn small" data-open-map-bind title="进入独立地图绑卡界面（选地图、绑线路、设起点，无需车辆连接）" @click="emit('navigate','mapbind')">地图绑卡</button>
      <button class="btn small" data-show-preview title="查看当前底图的 3D 静态预览，无需车辆连接" @click="emit('navigate','simulation')">3D 预览</button>
      <span class="bar-space"></span>
      <button class="btn small" data-show-properties :aria-pressed="panel==='properties'" @click="togglePanel('properties')">属性</button>
      <button class="btn small ghost" :aria-pressed="panel==='keys'" @click="togglePanel('keys')">快捷键</button>
      <button class="btn small" data-map-focus :aria-pressed="focusMode" @click="toggleFocus">{{ focusMode?'退出专注':'专注' }} · F</button>
    </div>
  <aside v-show="panel==='tools' || panel==='files'" class="demo-panel me-panel" aria-label="模块库与地图工具" data-editor-tools>
    <template v-if="panel!=='files'">
    <LinePanel :lines="editLines" :current="activeLine" :count="lineItems.length" @select="selectLine" @change="changeLine" />
    <section class="me-card me-auto-card">
      <div class="me-card-head">
        <div class="me-card-title">自动闭合</div>
        <span class="me-chip">端口配对</span>
      </div>
      <p v-if="!lineItems.length" class="me-hint">点画布放第一段轨道。闭合需要两段可连接的轨道。</p>
      <p v-else-if="!canClosePorts" class="me-hint">{{ closureHint }}</p>
      <p v-else class="me-hint">
        系统按两个空闲端口的真实间距适配直轨长度；直轨自由端略超长时自动缩短并保留已连端。
      </p>
      <div class="me-actions">
        <button class="btn small primary" type="button" :disabled="!canClosePorts" @click="closeReadyGap">一键闭合</button>
        <button
          class="btn small"
          :class="autoPickMode ? 'primary' : 'ghost'"
          type="button"
          :disabled="!canClosePorts && !autoPickMode"
          :aria-pressed="autoPickMode"
          @click="toggleAutoPick"
        >{{ autoPickMode ? '取消选端口' : '点选两个端口' }}</button>
      </div>
      <div v-if="autoPickMode" class="me-hint me-auto-pick">{{ autoPickHint }}</div>
      <div v-if="autoCandidates.length" class="me-auto-list">
        <div class="me-hint">找到 {{ autoCandidates.length }} 个可闭合目标，请点选一个：</div>
        <button
          v-for="candidate in autoCandidates"
          :key="`${candidate.fromKey}|${candidate.toKey}`"
          class="me-candidate"
          type="button"
          @click="applyAutoClose(candidate.fromKey, candidate.toKey)"
        >
          <span>{{ candidate.fromLabel }} ↔ {{ candidate.toLabel }}</span>
          <em v-if="candidate.mode === 'shorten'">自动缩短 {{ candidate.repair?.instanceId }} 的直轨 {{ displayMm(candidate.overshoot) }} mm（{{ displayMm(candidate.oldLength) }} → {{ displayMm(candidate.length) }} mm）</em>
          <em v-else>{{ displayMm(candidate.length) }} mm · {{ candidate.mode === 'coaxial' ? '同轴直连' : `斜接演示补段 ${displayMm(candidate.maxDeflectionDeg, 2)}°` }}</em>
        </button>
      </div>
    </section>

    <section class="me-card me-library-card">
      <div class="me-card-head">
        <div class="me-card-title">模块库 · 下一段</div>
        <span class="me-chip">{{ rack ? '1 件可用' : (MODULE_LIBRARY.length + 1) + ' 件工具' }}</span>
      </div>
      <div v-if="rack" class="me-hint" data-rack-policy>旋转切轨 A、B 仅适配摩擦板。其余灰色机构尚待确认。</div>
      <div class="me-library">
        <button
          v-for="entry in MODULE_LIBRARY"
          :key="entry.id"
          class="me-library-item"
          :class="{ active: activeLibraryId === entry.id }"
          type="button"
          :aria-pressed="activeLibraryId === entry.id"
          :data-library-id="entry.id"
          :disabled="!!unavailable(entry)" :title="unavailable(entry) || entry.uiKind"
          @click="chooseLibrary(entry, $event)"
        >
          <span class="me-lib-icon" :style="{ color: entry.tone }" aria-hidden="true">
            <svg v-if="entry.icon === 'straight'" viewBox="0 0 24 24"><path d="M8 3v18M16 3v18M8 6h8M8 12h8M8 18h8" /></svg>
            <svg v-else-if="entry.icon === 'curve'" viewBox="0 0 24 24"><path d="M6 21V13a7 7 0 0 1 7-7h6M15 2l4 4-4 4" /></svg>
            <svg v-else-if="entry.icon === 'rotation'" viewBox="0 0 24 24"><path d="M3 21V12h9M12 12V3M12 12l6 6M15 15l3 3-3 1.5" /></svg>
            <svg v-else-if="entry.icon === 'translation'" viewBox="0 0 24 24"><path d="M5 3v18M19 3v18M5 8h14M5 16h14M10 11h4m-2-2 2 2-2 2" /></svg>
            <svg v-else-if="entry.icon === 'dualTransfer'" viewBox="0 0 24 24"><path d="M3 4v16M7 4v16M13 4v16M17 4v16M3 7h14M3 17h14M17 12h6m-3-3 3 3-3 3" /></svg>
            <svg v-else-if="entry.icon === 'lift'" viewBox="0 0 24 24"><path d="M3 6h12M5 6v3M13 6v3M3 14h12M5 14v3M13 14v3M20 4v16m-2.5-13.5L20 4l2.5 2.5M17.5 17.5L20 20l2.5-2.5" /></svg>
            <svg v-else-if="entry.icon === 'endTransfer'" viewBox="0 0 24 24"><path d="M4 6h16M4 18h16M8 6v12M16 6v12M3 12h4m10 0h4M7 9l-3 3 3 3m10-6 3 3-3 3" /></svg>
            <svg v-else viewBox="0 0 24 24"><path d="M12 3v18M3 12h18M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z" /></svg>
          </span>
          <span v-if="entry.id === 'dual-transfer'" class="me-library-label">双轨<wbr /><span class="me-switch-name">平移切轨</span></span>
          <span v-else class="me-library-label">{{ rack && entry.id === 'straight' ? '销齿直轨' : entry.uiKind }}</span>
          <span v-if="entry.variants" class="me-ab-badge">A/B</span>
          <span v-else-if="entry.icon === 'lift'" class="me-lift-badge">升降</span>
        </button>
        <button
          class="me-library-item me-library-tap"
          :class="{ active: tapToolActive }"
          type="button"
          :aria-pressed="tapToolActive"
          aria-label="T 形支线工具：从端口或直轨中段拖到另一端口或中段"
          :data-library-id="TAP_TOOL_ID" :disabled="rack" :title="rack ? '齿轮齿条板的 T 形支线尚未确认' : ''"
          @click="chooseTapTool($event)"
        >
          <span class="me-lib-icon" :style="{ color: TAP_TOOL_ENTRY.tone }" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M7 3v18M17 3v18M7 12h10M19 12h2M12 9.5l2.5 2.5-2.5 2.5L9.5 12Z" />
            </svg>
          </span>
          <span class="me-library-label">T 形支线</span>
          <span class="me-tap-badge">拖接</span>
        </button>
      </div>

      <TrackVariantPicker v-if="activeVariant" scope="placement" :family="activeLibraryEntry"
        :current="activeVariant.key" @choose="setVariant" />

      <div v-if="activeDef && !tapToolActive" class="me-placement-settings" data-placement-settings>
        <div v-if="activeModuleId === 'straight'" class="me-length-mode" role="group" aria-label="直轨放置方式">
          <button type="button" data-length-mode="fixed" :aria-pressed="!fitGap" @click="setFitGap(false)">按指定长度</button>
          <button type="button" data-length-mode="fit" :aria-pressed="fitGap" :disabled="gapFitDisabled" @click="setFitGap(true)">自动补齐缺口</button>
        </div>
        <div v-else-if="!activeVariant" class="me-card-title">新放置参数</div>
        <p v-if="fitGap" class="me-hint">悬停绿色端口查看缺口长度，点击补齐。完成后恢复按指定长度放置。</p>
        <label v-for="(spec, key) in fitGap ? {} : activeDef.params" :key="key" class="me-field">
          <span>{{ spec.label }}</span>
          <input type="number" :min="spec.min" :max="spec.max" :step="spec.step" :value="placementParamValue(key)"
            :aria-label="`新放置${spec.label}`" :data-placement-param="key" @keydown.enter.prevent="$event.target.blur()" @input="onPlacementParamInput(key, $event.target.value)" />
          <em>{{ spec.unit || 'mm' }}</em>
        </label>
        <label v-if="!fitGap && !rack && placementPorts.length > 1" class="me-field">
          <span>接入端口</span>
          <select :value="placementEntryByLibrary[activeLibraryId] || ''" aria-label="接入端口" data-placement-entry
            @pointerdown="entryPointer = true" @keydown="entryPointer = false" @blur="entryPointer = false" @change="chooseEntry">
            <option value="">自动选择</option>
            <option v-for="port in placementPorts" :key="port.id" :value="port.id">{{ placementPortLabel(port) }}</option>
          </select>
        </label>
        <p v-if="!placementConfig.ok" class="me-notice error" data-placement-error role="status">{{ placementConfig.message }}</p>
        <p v-else-if="fitGap" class="me-hint">仅补齐同层、同轴且相向的两个端口。</p>
        <p v-else-if="activeDef.params.slopeDeg && placementConfig.ok" class="me-hint" data-placement-rise>
          <template v-if="placementConfig.params.slopeDeg">坡度设为 0° 后可自动补齐缺口。</template>正值上坡，负值下坡。高差 {{ displayMm(straightRiseMm(placementConfig.params), 2) }} mm。
        </p>
        <p v-else-if="rack" class="me-hint">水平销齿直轨，建议按 12 mm 节距设置轨长。试运行时配套小车沿连续直轨往返。</p>
        <p v-else-if="activeVariant" class="me-hint">{{ activeVariant.hint }}。切换变量时接入端口保持不变。</p>
        <p v-else-if="activeModuleId === 'translation'" class="me-hint" data-translation-insertion-hint>点击直轨中段可拆分插入，A 线保持贯通，B 线端口留空；也可从绿色空闲端口放置。</p>
        <p v-else-if="activeDef.sidePairs" class="me-hint">悬停绿色端口，按 <kbd>Tab</kbd> 切换横移方向。点击端口后落轨。</p>
        <p v-else class="me-hint">可在吸附前设置长度，并指定切轨的接入端口。</p>
      </div>
      <p v-if="!fitGap && placementConfig.ok" class="me-hint">{{ paletteHint }}</p>
    </section>

    <section class="me-card">
      <div class="me-card-head">
        <div class="me-card-title">线路状态</div>
        <span
          class="me-chip"
          :class="{ ok: !!assembled && !trialWarning && (rack || ordinaryFreePortCount === 0) && routedModuleCount >= lineItems.length }"
        >{{ lineStatus }}</span>
      </div>
      <div class="me-kv"><span>模块数</span><b>{{ lineItems.length }} 件</b></div>
      <div class="me-kv"><span>空闲端口</span><b>{{ freePortCount }} 个</b></div>
      <div v-if="!rack" class="me-kv"><span>闭环</span><b>{{ loopStatus }}</b></div>
      <p v-if="trialWarning" class="me-notice error" data-line-warning>{{ trialWarning }}</p>
      <div v-if="rack" class="me-hint">{{ assembled ? '直轨已接通，销齿车保持车头朝向。' : '同向连接水平直轨，总长须大于车长 230.4 mm。' }}</div>
      <div v-else class="me-hint">
        {{ assembled ? `本线 ${lineVehicles(activeLine).length} 辆车，路线 ${Math.round(assembled.length)} mm，途经 ${routedModuleCount}/${lineItems.length} 件${loopCoverageNote}` : !lineItems.length ? '点画布放第一件轨道。' : '当前拼装没有可运行的闭合路线：存在空闲端口或死端。' }}
      </div>
    </section>
    </template>
    <template v-else>
    <section class="me-card">
      <div class="me-card-title">地图文件</div>
      <div class="me-actions">
        <button class="btn small" type="button" data-backup-design @click="backupDesign">导出完整草稿</button>
        <button class="btn small primary" @click="toggleIo">导入 / 导出</button>
        <button class="btn small" data-new-blank-map @click="createBlankMap">新建空白地图</button>
        <button class="btn small" @click="restoreDefault">加载示例闭环</button>
        <button class="btn small" data-lines-example @click="loadLineExample">双线示例</button>
        <button class="btn small" data-motion-example @click="loadMotionExample">RFID 定位示例</button>
      </div>
    </section>
    <section class="me-card me-save-card" data-editor-section="local-saves">
      <div class="me-card-head">
        <div class="me-card-title">本地存档</div>
        <span class="me-chip">{{ savedMaps.length }} 份</span>
      </div>
      <p class="me-hint">本机仅保存地图、线路和信息牌。恢复会替换地图，清空负载、运行绑定和实例属性。完整配置请用顶部「存为方案」或导出草稿。</p>
      <div class="me-save-row">
        <input
          v-model="saveNameInput"
          type="text"
          maxlength="40"
          placeholder="命名当前编辑图"
          aria-label="本地存档名称"
          data-save-name-input
          @keydown.enter.prevent="saveCurrentMap($event)"
        />
        <button class="btn small primary" type="button" data-save-current @click="saveCurrentMap($event)">存地图到本机</button>
      </div>
      <div v-if="savedMapsError" class="me-notice error me-save-message">{{ savedMapsError }}</div>
      <div
        v-if="pendingOverwriteName"
        class="me-save-confirm"
        data-confirm="overwrite"
        role="group"
        aria-label="覆盖本地存档确认"
      >
        <span>存档「{{ pendingOverwriteName }}」已存在，确认用当前编辑图覆盖原存档？</span>
        <div class="me-save-confirm-actions">
          <button
            class="btn small danger"
            type="button"
            data-confirm-overwrite
            :aria-label="`确认覆盖存档 ${pendingOverwriteName}`"
            @click="confirmOverwriteMap($event)"
          >确认覆盖</button>
          <button class="btn small ghost" type="button" data-cancel-overwrite @click="cancelOverwriteMap($event)">取消</button>
        </div>
      </div>
      <div v-if="!savedMaps.length" class="me-hint me-save-empty">暂无本地存档。可保存空图、默认图或已编辑地图。</div>
      <ul v-else class="me-save-list">
        <li
          v-for="entry in savedMaps"
          :key="entry.name"
          class="me-save-item"
          :class="{ active: savedActiveName === entry.name }"
          :data-saved-name="entry.name"
        >
          <div class="me-save-meta">
            <b :title="entry.name">{{ entry.name }}</b>
            <em>{{ entry.moduleCount }} 件 · {{ formatSavedAt(entry.savedAt) }}</em>
          </div>
          <div
            v-if="pendingDeleteName === entry.name"
            class="me-save-confirm me-save-delete-confirm"
            role="group"
            :aria-label="`删除本地存档确认 ${entry.name}`"
            :data-confirm-delete-for="entry.name"
          >
            <span>确认删除「{{ entry.name }}」？仅移除这份本地存档，当前编辑图不变。</span>
            <div class="me-save-confirm-actions">
              <button
                class="btn small danger"
                type="button"
                :data-confirm-delete="entry.name"
                :aria-label="`确认删除存档 ${entry.name}`"
                @click="confirmRemoveSavedMap(entry.name, $event)"
              >确认删除</button>
              <button
                class="btn small ghost"
                type="button"
                :data-cancel-delete="entry.name"
                :aria-label="`取消删除存档 ${entry.name}`"
                @click="cancelRemoveSavedMap($event)"
              >取消</button>
            </div>
          </div>
          <div v-else class="me-save-actions">
            <button class="btn small" type="button" :aria-label="`恢复存档 ${entry.name}`" @click="restoreSavedMap(entry.name, $event)">恢复</button>
            <button class="btn small danger" type="button" :aria-label="`删除存档 ${entry.name}`" @click="requestRemoveSavedMap(entry.name, $event)">删除</button>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="ioOpen" class="me-card">
      <div class="me-card-head">
        <div class="me-card-title">JSON 地图</div>
        <span class="me-chip">version 2 · mm</span>
      </div>
      <p class="me-hint">{{ ioChanged ? '待导入文本已修改，下载当前地图不会包含这里的修改。' : '编辑下方文本后，点击导入才会替换地图。' }}</p>
      <textarea ref="ioInput" v-model="ioText" spellcheck="false" aria-label="地图 JSON"></textarea>
      <div v-if="ioError" class="me-notice error">{{ ioError }}</div>
      <div class="me-actions">
        <button class="btn small" type="button" @click="loadCurrentIntoText">读取当前</button>
        <button class="btn small ghost" type="button" @click="copyMap">复制输入内容</button>
        <button class="btn small ghost" type="button" @click="downloadMap">下载当前地图</button>
        <button class="btn small primary" type="button" @click="importMap($event)">导入</button>
      </div>
    </section>
    </template>
  </aside>
  <aside v-show="panel==='keys'" class="me-properties-panel" aria-label="地图快捷键">
    <section class="me-card"><div class="me-card-title">画布快捷键</div>
      <div v-for="[key, action] in keys" :key="key" class="me-kv"><span>{{ action }}</span><kbd>{{ key }}</kbd></div>
    </section>
  </aside>
  <aside v-show="panel==='properties'" ref="panelRef" class="me-properties-panel" aria-label="轨道属性" data-editor-properties>
    <section v-if="selectedModule && selectedDef" class="me-card me-properties-card" data-editor-section="properties">
      <div class="me-card-head">
        <div class="me-card-title">正在修改 {{ selectedModule.id }} · {{ selectedModule.name }}</div>
        <span v-if="selectedFormLabel" class="me-chip accent">{{ selectedFormLabel }}</span>
      </div>
      <label class="me-field">
        <span>模块名称</span>
        <input :value="selectedModule.name || selectedDef.name" type="text" maxlength="60" @change="onNameChange" />
      </label>
      <div class="me-kv"><span>端口状态</span><b>{{ selectedPortSummary }}</b></div>
      <label v-for="(spec, key) in selectedDef.params" :key="key" class="me-field">
        <span>{{ spec.label }}</span>
        <input
          type="number"
          :min="spec.min"
          :max="spec.max"
          :step="spec.step"
          :value="trackParamValue(key)"
          @input="trackParamDraft = { key, value: $event.target.value }"
          @blur="trackParamDraft = null"
          @keydown.esc.stop.prevent="cancelTrackParam(key, $event)"
          @keydown.enter.prevent="$event.target.blur()"
          :data-track-param="key"
          :aria-label="spec.label"
          @change="onParamChange(key, $event)"
        />
        <em>{{ spec.unit }}</em>
      </label>
      <p v-if="selectedDef.params.slopeDeg" class="me-hint" data-straight-elevations>
        入口 {{ displayMm(selectedPorts[0].world.y, 2) }} mm → 出口 {{ displayMm(selectedPorts[1].world.y, 2) }} mm
        · 高差 {{ displayMm(straightRiseMm(selectedParams), 2) }} mm
      </p>
      <div v-if="pendingLengthEdit && pendingLengthEdit.instanceId === selectedModule.id" class="me-notice me-anchor-choice" data-open-loop-edit>
        <b>轨长 {{ displayMm(selectedParams.length) }} → {{ displayMm(pendingLengthEdit.length) }} mm</b>
        <p class="me-hint">选择固定端，另一端会断开。{{ pendingLengthEdit.length < selectedParams.length ? '留出 ' + displayMm(selectedParams.length - pendingLengthEdit.length) + ' mm 缺口。' : '延长后可能与相邻轨道重叠。' }}</p>
        <div class="me-actions">
          <button
            v-for="entry in anchorChoices"
            :key="entry.portId"
            class="btn small primary"
            type="button"
            :data-keep-port="entry.portId"
            @click="applyLengthAndOpenPort(entry.portId)"
          >固定{{ entry.side }}端 · {{ entry.port.label || entry.portId }}</button>
          <button class="btn small ghost" type="button" @click="pendingLengthEdit = null; showNotice('已取消改长，原连接保持。')">取消</button>
        </div>
      </div>
      <TrackVariantPicker v-if="selectedSymbol && canChangeSymbol" scope="selection" :family="selectedSymbol.family"
        :current="selectedSymbol.variant.key" @choose="changeSelectedVariant" />
      <button type="button" class="btn primary me-install" data-open-install @click="openInstallation()">
        3D 安装附件<span v-if="attachmentCount">已装 {{ attachmentCount }} 件</span>
      </button>
      <SignReference :target="{ key:'module:'+selectedModule.id, id:selectedModule.id }" />
      <details class="me-ids">
        <summary>模块标识</summary>
        <div class="me-kv"><span>实例编号</span><code>{{ selectedModule.id }}</code></div>
        <div class="me-kv"><span>模块类型</span><b>{{ selectedSymbol?.family.uiKind || selectedDef.name }}</b></div>
        <div class="me-kv"><span>模块标识</span><code>{{ selectedDef.id }}</code></div>
      </details>
      <p class="me-hint">修改坐标或旋转时，相连模块整体随动，原有端口连接保持。</p>
      <label class="me-field">
        <span>世界 X</span>
        <input :value="displayMm(selectedModule.x)" type="number" step="1" @change="onGeometryChange('x', $event)" />
        <em>mm</em>
      </label>
      <label class="me-field">
        <span>世界 Z</span>
        <input :value="displayMm(selectedModule.z)" type="number" step="1" @change="onGeometryChange('z', $event)" />
        <em>mm</em>
      </label>
      <label class="me-field">
        <span>旋转</span>
        <input :value="selectedDegrees" type="number" step="90" min="0" max="359" @change="onGeometryChange('rot', $event)" />
        <em>°</em>
      </label>
      <details class="me-compose-card" :key="selectedModule.id" :open="selectedDef.id !== 'straight' || rack">
        <summary>继续拼接 · {{ selectedPorts.filter(p => !p.peer).length }} 个空闲端口</summary>
        <template v-if="selectedDef.id === 'dual-transfer'">
          <p class="me-hint">蓝色主轨和橙色副轨停在 1 号位。虚线是 2 号位，可从主轨任一端延伸直轨。</p>
          <div class="me-actions">
            <button v-for="entry in selectedPorts.filter(item => item.port.branch && !item.peer)" :key="entry.key"
              class="btn small primary" type="button" :data-extend-branch="entry.key" @click="extendBranch(entry, $event)"
            >{{ entry.portId === 'branch-in' ? '后端' : '前端' }}接支轨</button>
          </div>
        </template>
        <p v-else-if="rack" class="me-hint">可从任一端继续铺设销齿直轨，接入时自动保持销排同向。</p>
        <p v-else class="me-hint">可在直轨末端继续接切轨或弯轨；悬停端口会先显示预览。</p>
        <div class="me-actions">
          <button class="btn small ghost" type="button" :disabled="rack" @click="activateLibrary('end-transfer', $event)">端头切轨</button>
          <button class="btn small ghost" type="button" :disabled="rack" @click="activateLibrary('curve', $event)">弯轨</button>
          <button class="btn small ghost" type="button" @click="activateLibrary('straight', $event)">直轨</button>
        </div>
        <div class="me-port-list">
          <div v-for="entry in selectedPorts" :key="entry.key" class="me-port-row">
            <span><b>{{ entry.port.label || entry.portId }}</b><small>{{ entry.peer ? `已接 ${entry.peer}` : entry.port.tap ? '空闲 T 口' : '空闲端口' }}</small></span>
            <button v-if="!entry.peer && !entry.port.tap" class="btn small" type="button" :data-append-port="entry.key" @click="handlePortActivate(entry)">接入{{ activeLibraryEntry.uiKind }}</button>
          </div>
        </div>
      </details>
      <div v-if="selectedDef.id === 'straight' && selectedTapInfo.total" class="me-tap-manage">
        <div class="me-kv">
          <span>T 接驳口</span>
          <b>{{ selectedTapInfo.total }} 个 · {{ selectedTapInfo.empty }} 个空口</b>
        </div>
        <p class="me-hint">
          空 T 口可用「T 形支线」工具继续连接；删除支线会保留接驳口。整段支线不用时，可只清理没有支线连接的 T 口。
        </p>
        <div class="me-actions">
          <button
            class="btn small ghost"
            type="button"
            data-clean-empty-taps
            :disabled="!selectedTapInfo.empty"
            @click="cleanSelectedEmptyTaps($event)"
          >清理空 T（{{ selectedTapInfo.empty }}）</button>
        </div>
      </div>
      <div v-if="selectedDef.kind === 'lift'" class="me-lift-card" data-lift-info>
        <div class="me-lift-card-head">
          <span>提升轨拼装</span>
          <span class="me-chip accent">默认上位直通</span>
        </div>
        <p class="me-hint">
          地图静态预览与普通行车路线保持上位直通，轨长和升降行程可在上方编辑。
          需要查看升降动作时，请到「部件库」。
        </p>
      </div>
      <MapMarkerFields :instance="selectedModule" :line-items="lineItems" @change="onMarkersChange" @install="openInstallation" />
      <div class="me-actions">
        <button
          v-if="selectedDef.id === 'straight'"
          class="btn small primary"
          type="button"
          @click="fitSelectedToGap"
        >同轴精确补齐（可选）</button>
        <button class="btn small danger" type="button" @click="deleteSelected">{{ deleteLabel }}</button>
      </div>
    </section>

    <section v-else-if="multiSelected" class="me-card me-properties-card">
      <div class="me-card-title">{{ selectionLabel }}</div>
      <p class="me-hint">{{ selectedIds.join('、') }}</p>
      <p class="me-hint">按住 Ctrl 或 Shift 点击轨段可增减选择。单击一段可编辑属性。</p>
      <button class="btn small danger" type="button" @click="deleteSelected">删除选中轨段</button>
    </section>
    <section v-else class="me-card me-properties-card" data-editor-section="properties-empty">
      <div class="me-card-title">轨道属性</div>
      <p class="me-hint">点击画布中的轨道后，在这里编辑名称、尺寸、坐标和旋转，并从空闲端口继续拼接。</p>
    </section>
  </aside>


  <AttachmentEditor3D
    v-if="installation && active && selectedModule" :instance="selectedModule" :line-items="lineItems" :initial-key="selectedAttachmentKey" :initial-kind="installation.kind"
    @apply="onMarkersChange" @close="installation = null"
  />
  <div ref="stageRef" class="demo-stage me-stage">
    <svg
      ref="svgRef"
      class="me-svg"
      :class="{ 'is-panning': isPanning }"
      :viewBox="`0 0 ${size.w} ${size.h}`"
      tabindex="0"
      role="application"
      aria-label="二维轨道地图编辑画布"
      @wheel.prevent="onWheel"
      @pointerdown="onCanvasPointerDown"
      @pointermove="onCanvasPointerMove"
      @pointerup="onCanvasPointerUp"
      @pointercancel="onCanvasPointerCancel"
      @contextmenu="cancelCanvasAction"
      @pointerleave="clearTranslationInsertionHover"
    >
      <defs>
        <pattern id="me-dot-grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1" class="me-grid-dot" />
        </pattern>
      </defs>
      <rect :width="size.w" :height="size.h" fill="url(#me-dot-grid)" pointer-events="none" />

      <g :transform="worldTransform" :style="railStyle">
        <g class="me-machines" pointer-events="none">
          <g
            v-for="layer in machineLayers"
            :key="`machine-${layer.instance.id}`"
            :transform="machineTransform(layer.instance)"
          >
            <template v-if="layer.shape.type === 'switch'">
              <circle :cx="layer.shape.cx" :cy="layer.shape.cy" :r="layer.shape.r" class="me-machine-base" />
              <circle :cx="layer.shape.cx" :cy="layer.shape.cy" :r="layer.shape.r - 34" class="me-machine-inner" />
              <circle :cx="layer.shape.cx" :cy="layer.shape.cy" r="44" class="me-machine-hub" />
            </template>
            <template v-else-if="layer.shape.type === 'rot90'">
              <circle cx="0" cy="0" :r="layer.shape.r" class="me-machine-base" />
              <circle cx="0" cy="0" :r="layer.shape.r - 28" class="me-machine-inner" />
              <circle cx="0" cy="0" r="34" class="me-machine-hub" />
            </template>
            <template v-else>
              <rect
                :x="layer.shape.x"
                :y="layer.shape.y"
                :width="layer.shape.width"
                :height="layer.shape.height"
                :rx="layer.shape.rx"
                :class="layer.shape.type === 'lift' ? 'me-lift-shell' : (layer.shape.type === 'endTransfer' ? 'me-end-shell' : 'me-machine-base')"
              />
              <rect
                :x="layer.shape.x + 30"
                :y="layer.shape.y + 30"
                :width="layer.shape.width - 60"
                :height="layer.shape.height - 60"
                :rx="layer.shape.rx - 12"
                :class="layer.shape.type === 'lift' ? 'me-lift-inner' : (layer.shape.type === 'endTransfer' ? 'me-end-inner' : 'me-machine-inner')"
              />
            </template>
          </g>
        </g>

        <g class="me-inactive-lines" pointer-events="none" opacity="0.34">
          <g v-for="layer in inactiveLayers" :key="layer.id" :data-background-line="layer.lineId">
            <polyline v-for="(segment,i) in layer.segments" :key="i" :points="pointsAttr(segment)"
              fill="none" :stroke="layer.color" />
          </g>
        </g>
        <g class="me-tracks">
          <g
            v-for="layer in trackLayers"
            :key="layer.instance.id"
            class="me-track-group"
            :class="{ selected: selectedIds.includes(layer.instance.id), reference: alignment?.ref?.id === layer.instance.id, 'insert-target': insertionPreview?.straightId === layer.instance.id && insertionPreview.status === 'ready' }"
            :data-module-id="layer.instance.id"
            :style="{ '--rail-tone': layer.def?.tone || '#94a3b8' }"
            @pointerdown.stop="onModulePointerDown(layer.instance.id, $event)"
          >
            <g v-if="layer.def?.id === 'dual-transfer'" :transform="machineTransform(layer.instance)" class="me-dual-guide">
              <line :x1="layer.pitch" :x2="layer.pitch" :y1="-layer.half" :y2="layer.half" />
              <path :d="'M 90 0 H ' + (layer.pitch - 64) + ' m -36 -32 l 36 32 -36 32'" />
            </g>
            <path v-if="layer.def?.kind === 'endTransfer'" class="me-transfer-guide" :transform="machineTransform(layer.instance)" :d="transferGuide(layer.instance)" />
            <g v-for="path in layer.paths" :key="`${layer.instance.id}-${path.id}`" :data-path-id="path.id" :class="{ 'me-aux-rail': path.id === 'aux' }">
              <template v-for="(segment, segmentIndex) in path.segments" :key="segmentIndex">
                <polyline class="me-rail-hit" :points="pointsAttr(segment)" />
                <polyline class="me-rail-edge" :points="pointsAttr(segment)" />
                <polyline class="me-rail-body" :points="pointsAttr(segment)" />
                <polyline class="me-rail-groove" :points="pointsAttr(segment)" />
                <polyline class="me-rail-center" :points="pointsAttr(segment)" />
              </template>
            </g>
            <g
              v-if="layer.def?.kind === 'lift'"
              class="me-lift-mark"
              :data-lift-mark="layer.instance.id"
              aria-hidden="true"
              pointer-events="none"
            >
              <circle cx="0" cy="0" r="112" class="me-lift-badge-disc" />
              <path d="M-22 -54 L0 -76 L22 -54 M-22 54 L0 76 L22 54" class="me-lift-badge-arrow" />
              <text
                x="0"
                y="16"
                text-anchor="middle"
                class="me-lift-badge-text"
                :transform="`rotate(${liftMarkDegrees(layer.instance)})`"
              >升降</text>
            </g>
          </g>
        </g>

        <g v-if="insertionPreview?.paths?.length" class="me-preview me-insertion-preview" aria-hidden="true" pointer-events="none">
          <g v-for="path in insertionPreview.paths" :key="`insert-preview-${path.id}`">
            <template v-for="(segment, segmentIndex) in solidSegments(path)" :key="segmentIndex">
              <polyline class="me-preview-edge" :points="pointsAttr(segment)" />
              <polyline class="me-preview-body" :points="pointsAttr(segment)" />
              <polyline class="me-preview-flow" :points="pointsAttr(segment)" />
            </template>
          </g>
        </g>
        <g v-if="insertionPreview?.branchPorts?.length" class="me-preview-ports me-insertion-preview-ports" aria-hidden="true" pointer-events="none">
          <circle v-for="port in insertionPreview.branchPorts" :key="port.id" :cx="port.world.x" :cy="port.world.z" :r="7 / scale" />
        </g>
        <g v-if="activePreview?.paths?.length" class="me-preview" aria-hidden="true" pointer-events="none">
          <path v-if="activePreview.guide" class="me-transfer-guide" :transform="machineTransform(activePreview.instance)" :d="activePreview.guide" />
          <g v-for="path in activePreview.paths" :key="`preview-${path.id}`">
            <template v-for="(segment, segmentIndex) in solidSegments(path)" :key="segmentIndex">
              <polyline class="me-preview-edge" :points="pointsAttr(segment)" />
              <polyline class="me-preview-body" :points="pointsAttr(segment)" />
              <polyline class="me-preview-flow" :points="pointsAttr(segment)" />
            </template>
          </g>
        </g>
        <g v-if="activePreview?.ports?.length" class="me-preview-ports" aria-hidden="true" pointer-events="none">
          <circle v-for="p in activePreview.ports" :key="p.id" :data-preview-port="p.id" :cx="p.world.x" :cy="p.world.z" :r="7 / scale" />
        </g>
        <g v-if="wirePreview?.paths?.length" class="me-preview me-wire-placement-preview" aria-hidden="true" pointer-events="none">
          <g v-for="path in wirePreview.paths" :key="`wire-preview-${path.id}`">
            <template v-for="(segment, segmentIndex) in solidSegments(path)" :key="segmentIndex">
              <polyline class="me-preview-edge" :points="pointsAttr(segment)" />
              <polyline class="me-preview-body" :points="pointsAttr(segment)" />
              <polyline class="me-preview-flow" :points="pointsAttr(segment)" />
            </template>
          </g>
        </g>
        <g v-if="pendingGhost?.paths?.length" class="me-preview me-pending-preview" aria-hidden="true" pointer-events="none">
          <g v-for="path in pendingGhost.paths" :key="`pending-preview-${path.id}`">
            <template v-for="(segment, segmentIndex) in solidSegments(path)" :key="segmentIndex">
              <polyline class="me-preview-edge" :points="pointsAttr(segment)" />
              <polyline class="me-preview-body" :points="pointsAttr(segment)" />
              <polyline class="me-preview-flow" :points="pointsAttr(segment)" />
            </template>
          </g>
        </g>
        <g v-if="resizePreview?.paths?.length" class="me-preview me-resize-preview" aria-hidden="true" pointer-events="none">
          <g v-for="path in resizePreview.paths" :key="`resize-preview-${path.id}`">
            <template v-for="(segment, segmentIndex) in solidSegments(path)" :key="segmentIndex">
              <polyline class="me-preview-edge" :points="pointsAttr(segment)" />
              <polyline class="me-preview-body" :points="pointsAttr(segment)" />
              <polyline class="me-preview-flow" :points="pointsAttr(segment)" />
            </template>
          </g>
        </g>
        <g
          v-if="tapPreview?.status === 'ready' && tapPreview.paths.length"
          class="me-preview me-tap-branch-preview"
          aria-hidden="true"
          pointer-events="none"
        >
          <g v-for="path in tapPreview.paths" :key="`tap-preview-${path.id}`">
            <template v-for="(segment, segmentIndex) in solidSegments(path)" :key="segmentIndex">
              <polyline class="me-preview-edge" :points="pointsAttr(segment)" />
              <polyline class="me-preview-body" :points="pointsAttr(segment)" />
              <polyline class="me-preview-flow" :points="pointsAttr(segment)" />
            </template>
          </g>
        </g>
      </g>

      <g
        v-if="tapToolActive"
        class="me-tap-candidates"
        :class="{ dragging: !!tapDragState }"
        role="group"
        aria-label="T 形支线可接驳直轨区段"
      >
        <line
          v-for="zone in tapZones"
          :key="zone.key"
          :x1="zone.x1"
          :y1="zone.y1"
          :x2="zone.x2"
          :y2="zone.y2"
          class="me-tap-zone"
          :class="{ active: zone.active }"
          :data-tap-zone="zone.key"
          @pointerdown.stop="onTapZonePointerDown(zone, $event)"
        />
      </g>

      <g v-if="wirePreview?.from" class="me-wire-line" :class="{ invalid: !!wirePreview.error, ready: wirePreview.status === 'closed' }" aria-hidden="true" pointer-events="none">
        <line :x1="wirePreview.from.sx" :y1="wirePreview.from.sy" :x2="wirePreview.to.sx" :y2="wirePreview.to.sy" />
        <circle v-if="wirePreview.status === 'closed'" :cx="wirePreview.to.sx" :cy="wirePreview.to.sy" r="17" class="me-wire-snap-ring" />
      </g>

      <g
        v-if="tapDragState?.moved && tapLeader"
        class="me-tap-leader"
        :class="{ invalid: tapPreview?.status === 'rejected', ready: tapPreview?.status === 'ready' }"
        aria-hidden="true"
        pointer-events="none"
      >
        <line
          :x1="tapLeader.from.sx"
          :y1="tapLeader.from.sy"
          :x2="tapLeader.to.sx"
          :y2="tapLeader.to.sy"
        />
        <circle :cx="tapLeader.to.sx" :cy="tapLeader.to.sy" r="17" class="me-tap-leader-ring" />
        <circle :cx="tapLeader.from.sx" :cy="tapLeader.from.sy" r="7" class="me-tap-leader-origin" />
      </g>

      <g class="me-attachments" aria-label="轨道安装附件">
        <line v-for="item in attachmentGlyphs" :key="'stem-' + item.key" :x1="item.cx" :y1="item.cz" :x2="item.x" :y2="item.z"
          stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3" pointer-events="none" />
        <g
          v-for="attachment in attachmentGlyphs"
          :key="attachment.key"
          class="me-attachment"
          :class="[`kind-${attachment.kind}`, { selected: selectedAttachmentKey === attachment.key, dragging: attachmentDrag?.key === attachment.key, grouped: attachmentGroups.byKey.has(attachment.key) }]"
          :transform="`translate(${attachment.x} ${attachment.z}) rotate(${attachment.angle}) scale(.29 ${attachment.kind === 'photoelectric' && attachment.marker.side !== 'right' ? -.29 : .29})`"
          :data-attachment-id="attachment.marker.id"
          :data-attachment-kind="attachment.kind"
          :data-attachment-anchor="attachment.anchor"
          tabindex="0"
          role="button"
          :aria-label="`${attachment.kindLabel} ${attachment.marker.id}，${attachment.marker.offset} 毫米，点击进入 3D 安装，拖动调整里程`"
          @pointerdown.stop="beginAttachmentDrag(attachment, $event)"
          @keydown.enter.stop="selectAttachment(attachment); openInstallation()"
          @keydown.space.prevent.stop="selectAttachment(attachment); openInstallation()"
        >
          <template v-if="attachment.kind === 'rfid'">
            <rect x="-31" y="-18" width="62" height="36" rx="5" class="me-attachment-card" />
            <path d="M-19 -7h38M-19 0h38M-19 7h25" class="me-attachment-lines" />
          </template>
          <template v-else-if="attachment.kind === 'qrcode'">
            <rect x="-27" y="-18" width="54" height="36" rx="4" class="me-attachment-card" />
            <path d="M-13 -13h10v10h-10zM3 -13h10v10H3zM-13 3h10v10h-10zM3 3h4v4h6v6H3z" fill="#0f172a" />
          </template>
          <template v-else-if="attachment.kind === 'mark'">
            <path d="M-24 0h48" class="me-mark-base" />
            <rect x="-16" y="-13" width="32" height="26" rx="3" class="me-mark-plate" />
            <path d="M-8 -6h16M-8 0h16M-8 6h10" class="me-attachment-lines" />
          </template>
          <template v-else>
            <path d="M-10 0h20v28h30" class="me-sensor-bracket" />
            <rect x="32" y="18" width="34" height="24" rx="5" class="me-sensor-body" />
            <circle cx="60" cy="30" r="5" class="me-sensor-lens" />
          </template>
          <circle r="43" class="me-attachment-hit" />
        </g>
        <g v-for="group in attachmentGroups.groups" :key="'rfid-' + group[0].key" class="me-rfid-count"
          :transform="'translate(' + group[Math.floor(group.length / 2)].x + ' ' + group[Math.floor(group.length / 2)].z + ')'"
          @pointerdown.stop="beginAttachmentDrag(group[Math.floor(group.length / 2)], $event)">
          <rect x="-20" y="-10" width="40" height="20" rx="10" />
          <text text-anchor="middle" y="4">{{ group.length }} 张</text>
        </g>
      </g>

      <g v-if="tapToolActive" class="me-tap-ticks" aria-hidden="true" pointer-events="none">
        <g
          v-for="tick in tapTicks"
          :key="tick.key"
          class="me-tap-tick"
          :class="{ active: tick.active, origin: tick.origin }"
          :transform="`translate(${tick.sx} ${tick.sy})`"
          :data-tap-tick="tick.key"
        >
          <path d="M0 -4.6L4.6 0L0 4.6L-4.6 0Z" />
        </g>
      </g>

      <g class="me-ports">
        <g
          v-for="port in freePorts"
          :key="port.key"
          class="me-port"
          :class="{
            picked: port.picked,
            hovered: port.hovered,
            'preview-target': port.previewTarget,
            'is-tap-port': port.tap,
            'tap-tool': tapToolActive,
            passive: port.tap && !tapToolActive
          }"
          :transform="`translate(${port.sx} ${port.sy})`"
          role="button"
          :aria-label="`空闲端口 ${port.instance.name || port.instance.id} ${port.port.label || port.portId}`"
          :data-port-key="port.key"
          @pointerdown.stop="onPortPointerDown(port, $event)"
          @pointerenter="onPortEnter(port)"
          @pointerleave="onPortLeave(port.key)"
          @click.stop="onPortClick(port, $event)"
        >
          <template v-if="port.tap">
            <circle r="22" class="me-port-hit" />
            <circle v-if="port.previewTarget" r="19" class="me-port-pulse" />
            <rect x="-8" y="-8" width="16" height="16" rx="2" transform="rotate(45)" class="me-port-ring me-tap-port-shape" />
            <rect x="-4.5" y="-4.5" width="9" height="9" rx="1" transform="rotate(45)" class="me-port-core me-tap-port-core" />
          </template>
          <template v-else>
            <circle r="22" class="me-port-hit" />
            <circle v-if="port.previewTarget" r="19" class="me-port-pulse" />
            <circle r="11.5" class="me-port-ring" />
            <circle r="4.2" class="me-port-core" />
            <line
              :x1="port.dirX * 13"
              :y1="port.dirZ * 13"
              :x2="port.dirX * 24"
              :y2="port.dirZ * 24"
              class="me-port-arrow"
            />
            <polygon :points="port.arrowHead" class="me-port-arrow" />
          </template>
        </g>
      </g>

      <!--
        当前选中直轨的调长手柄放在端口之后绘制：缩小时相邻端口可能只隔几十像素，
        手柄必须优先接收指针，不能被上方端口的命中圈抢走；取消选中即恢复端口拾取。
      -->
      <g class="me-resize-handles" role="group" aria-label="开放直轨自由端长度手柄">
        <g
          v-for="handle in resizeHandles"
          :key="handle.key"
          class="me-resize-handle"
          :class="{ active: resizeState?.instanceId === handle.instanceId, invalid: resizeState?.preview?.status === 'rejected' }"
          :transform="`translate(${handle.sx} ${handle.sy})`"
          role="slider"
          tabindex="0"
          :aria-label="`拖动调整 ${handle.label} 的自由端长度，当前 ${displayMm(handle.length)} 毫米`"
          :aria-valuemin="handle.min"
          :aria-valuemax="handle.max"
          :aria-valuenow="resizeState?.instanceId === handle.instanceId ? displayMm(resizeState.desiredLength) : displayMm(handle.length)"
          :data-resize-id="handle.instanceId"
          @pointerdown.stop.prevent="beginResize(handle, $event)"
          @click.stop
        >
          <line
            :x1="-handle.dirX * 38"
            :y1="-handle.dirZ * 38"
            x2="0"
            y2="0"
            class="me-resize-stem"
          />
          <circle r="14" class="me-resize-hit" />
          <circle r="9" class="me-resize-knob" />
          <path d="M-4 -2L0 -6L4 -2M-4 2L0 6L4 2" class="me-resize-glyph" />
        </g>
      </g>
    </svg>

    <dialog ref="attachmentDialog" class="me-pick-attachments" aria-label="选择安装附件" @close="clearAttachmentChoices">
      <header><strong>选择安装附件 · {{ attachmentChoices.length }} 件</strong>
        <button type="button" class="btn small" @click="attachmentDialog.close()">取消</button>
      </header>
      <p>按里程排序，已标出最接近点击位置的附件。放大地图后可单独拖动。</p>
      <div>
        <button v-for="item in attachmentChoices" :key="item.key" :data-pick-id="item.marker.id" type="button"
          :aria-current="item.key === nearestKey ? 'true' : undefined" @click="chooseAttachment(item)">
          <span><b>{{ item.marker.id }}</b><small>{{ item.kindLabel }} · {{ item.instanceId }} · {{ item.marker.pathId }} {{ item.marker.side === 'right' ? '右侧' : item.marker.side ? '左侧' : '' }}</small></span>
          <b>{{ item.marker.offset }} mm<small v-if="item.key === nearestKey">最近</small></b>
        </button>
      </div>
    </dialog>

    <svg v-if="alignment?.adjusted" class="align-preview" :viewBox="'0 0 '+size.w+' '+size.h" aria-hidden="true">
      <g :transform="worldTransform">
        <line :x1="alignment.ref.point.x" :y1="alignment.ref.point.z" :x2="alignment.end.x" :y2="alignment.end.z" class="guide" />
        <line :x1="alignment.free.world.x" :y1="alignment.free.world.z" :x2="alignment.end.x" :y2="alignment.end.z" />
        <circle :cx="alignment.end.x" :cy="alignment.end.z" :r="5/scale" />
        <polyline v-for="(path,n) in previewPaths" :key="n" :points="pointsAttr(path.points)" />
      </g>
    </svg>
    <div class="me-toolbar" role="toolbar" aria-label="画布视图">
      <button type="button" title="缩小画布" aria-label="缩小画布" @click="zoomBy(1 / 1.25)">−</button>
      <span class="me-zoom-value" title="当前缩放">{{ zoomPercent }}%</span>
      <button type="button" title="放大画布" aria-label="放大画布" @click="zoomBy(1.25)">+</button>
      <span class="me-toolbar-sep"></span>
      <button type="button" class="me-fit-btn" title="居中并适配全部轨道" @click="fitView">居中适配</button>
      <span class="me-toolbar-sep"></span>
      <button type="button" class="me-undo-btn" title="撤销 (Ctrl+Z)" aria-label="撤销" :disabled="!canUndo" @click="undo($event)">↶<span> 撤销</span></button>
      <button type="button" class="me-redo-btn" title="重做 (Ctrl+Y)" aria-label="重做" :disabled="!canRedo" @click="redo($event)">↷<span> 重做</span></button>
      <span class="me-toolbar-sep"></span>
      <button type="button" class="me-pending-btn" title="在画布自由放置未吸附待放件" :class="{ active: !!pending }" :aria-pressed="!!pending" @click="togglePending($event)">＋ 待放件</button>
    </div>

    <div class="me-canvas-status" :class="{ roomy: size.w >= 720, blocked: trialWarning }">
      <span class="me-status-dot"></span><b>{{ freePortCount }}</b> 个空闲端口 · {{ !lineItems.length || rack || trialWarning ? lineStatus : loopStatus }}
    </div>

    <div
      v-if="!wireState && !resizeState && !pending && !tapToolActive && (insertionActive || autoPickMode || (activeDef && (activePreview || (!selectedModule && freePortCount))))"
      class="me-placement-tip"
      :class="{ active: insertionPreview?.status === 'ready' || (!!activePreview && !activePreview.error), error: insertionPreview?.status === 'rejected' || !!activePreview?.error, picking: autoPickMode }"
      role="status"
      aria-live="polite"
    >
      <template v-if="insertionPreview?.status === 'rejected'">
        <b>无法插入：</b>{{ insertionPreview.message }}
      </template>
      <template v-else-if="insertionPreview?.status === 'ready'">
        {{ insertionPreview.message }}<span class="me-dot-sep">·</span>点按插入 · Esc 退出<span class="me-dot-sep">·</span><kbd>Ctrl+Z</kbd> 撤销
      </template>
      <template v-else-if="autoPickMode">
        自动闭合点选中：请依次点选两个空闲端口，Tab 保持原生导航
      </template>
      <template v-else-if="activePreview?.error">
        <b>该端口暂不可放置：</b>{{ activePreview.error }}
        <template v-if="nextTransferEntry"><kbd>Tab</kbd> 换侧</template>
      </template>
      <template v-else-if="activePreview">
        <template v-if="activeVariants.length">
          <kbd>Tab</kbd> 切换符号变量
          <span class="me-dot-sep">·</span>
        </template>
        <template v-else-if="nextTransferEntry">
          <kbd>Tab</kbd> 换侧 <span class="me-dot-sep">·</span>
        </template>
        当前 <b>{{ activePreview.variant.label }}</b>
        <span v-if="activeVariant" data-variant-entry>· {{ activePreview.entryLabel }}接入</span>
        <b v-if="nextTransferEntry" data-transfer-entry>{{ activePreview.entryLabel }}接入</b>
        <template v-if="activeModuleId === 'straight'"> · {{ fitGap ? '补齐' : '指定长度' }} {{ displayMm(activePreview.result.params.length) }} mm</template>
        <b v-if="activePreview.gapHint" data-gap-hint :class="{ 'me-overrun': activePreview.overrun }">{{ activePreview.gapHint }}</b>
        <span class="me-dot-sep">·</span>
        点击端口落轨
        <span class="me-dot-sep">·</span>
        <kbd>Esc</kbd> 退出
      </template>
      <template v-else-if="insertionActive">平移切轨 · 点直轨中段插入，拖动平移画布，Esc 或右键退出</template>
      <template v-else>
        <b>{{ activeLibraryEntry.uiKind }}</b>
        <span class="me-dot-sep">·</span>
        悬停空闲端口显示半透明预览
        <span class="me-dot-sep">·</span>
        <template v-if="activeVariants.length || activeDef.sidePairs">
          <kbd>Tab</kbd> {{ activeDef.sidePairs ? '换侧' : '切换符号变量' }}
          <span class="me-dot-sep">·</span>
        </template>
        点击才落轨
      </template>
    </div>

    <div
      v-if="wireState?.moving"
      class="me-placement-tip"
      :class="{ active: wirePreview?.status === 'closed', error: !!wirePreview?.error, picking: false }"
      role="status"
      aria-live="polite"
    >
      <template v-if="wirePreview?.error">
        <b>无法在这些端口之间拉线闭合：</b>{{ wirePreview.error }}
      </template>
      <template v-else-if="wirePreview?.status === 'closed'">
        <b>松开确认拉线闭合</b>
        <span class="me-dot-sep">·</span>
        {{ wirePreview.summary }}
        <span class="me-dot-sep">·</span>
        实时预览不计入地图，<kbd>Esc</kbd> 取消
      </template>
      <template v-else>
        从 <b>{{ autoPortLabel(wireState.fromKey) }}</b> 拉线：拖到另一个朝向彼此的空闲端口并松开确认
        <span class="me-dot-sep">·</span>
        <kbd>Esc</kbd> 取消
      </template>
    </div>

    <div
      v-if="resizeState"
      class="me-placement-tip"
      :class="{ active: resizeState.preview?.status === 'resized' && resizeState.preview?.changed, error: resizeState.preview?.status === 'rejected', picking: !resizeState.moved }"
      role="status"
      aria-live="polite"
    >
      <template v-if="resizeState.preview?.status === 'rejected'">
        <b>此长度不可用（地图保持原样）：</b>{{ resizeState.preview.message }}
      </template>
      <template v-else>
        <b>拖动直轨自由端：</b>{{ displayMm(resizeState.preview?.oldLength ?? 0) }} → {{ displayMm(resizeState.preview?.newLength ?? 0) }} mm
        <span class="me-dot-sep">·</span>
        已连端保持
        <span class="me-dot-sep">·</span>
        松开落定，<kbd>Esc</kbd> 取消
      </template>
    </div>

    <div
      v-if="pending && !wireState && !resizeState"
      class="me-placement-tip active"
      role="status"
      aria-live="polite"
    >
      <b>待放件 · {{ pendingDefName }}</b>
      <span class="me-dot-sep">·</span>
      {{ !lineItems.length ? '点画布放第一件' : '点按画布定位' }}
      <span class="me-dot-sep">·</span>
      <kbd>R</kbd> 旋转 90°（当前 {{ pendingDegrees }}°）
      <span class="me-dot-sep">·</span>
      拖动画布平移
      <template v-if="activeVariants.length"><span class="me-dot-sep">·</span><kbd>Tab</kbd> 切换 A/B</template>
      <span class="me-dot-sep">·</span>
      <kbd>Esc</kbd> 取消
    </div>

    <div
      v-if="tapDragState"
      class="me-placement-tip me-tap-tip"
      :class="{ active: tapPreview?.status === 'ready', error: tapPreview?.status === 'rejected', picking: !tapPreview }"
      role="status"
      aria-live="polite"
    >
      <template v-if="tapPreview?.status === 'rejected'">
        <b>无法接驳（地图保持原样）：</b>{{ tapPreview.error }}
      </template>
      <template v-else-if="tapPreview?.status === 'ready'">
        <b>松开确认 T 形支线</b>
        <span class="me-dot-sep">·</span>
        长 {{ displayMm(tapPreview.result.length, 2) }} mm
        <span class="me-dot-sep">·</span>
        T 点偏斜 {{ displayMm(tapPreview.result.skewDeg, 2) }}°
        <span class="me-dot-sep">·</span>
        {{ tapPreview.result.tapsAdded?.length ? `新增 ${tapPreview.result.tapsAdded.length} 个 T 口` : '复用已有 T 口' }}
        <span class="me-dot-sep">·</span>
        实时预览不计入地图/历史，<kbd>Esc</kbd> 取消
      </template>
      <template v-else-if="tapDragState.moved">
        从 <b>{{ tapDragState.originLabel }}</b> 拖到另一空闲端口或淡蓝直轨区段；当前未命中目标，松开不会改动地图
        <span class="me-dot-sep">·</span>
        <kbd>Esc</kbd> 取消
      </template>
      <template v-else>
        从 <b>{{ tapDragState.originLabel }}</b> 起笔：拖到另一端口或淡蓝直轨区段，松开确认；单击不会落轨
        <span class="me-dot-sep">·</span>
        <kbd>Esc</kbd> 取消
      </template>
    </div>

    <div
      v-else-if="tapToolActive"
      class="me-placement-tip me-tap-tip active"
      role="status"
      aria-live="polite"
    >
      <b>T 形接驳支线</b>
      <span class="me-dot-sep">·</span>
      从绿色端口或淡蓝直轨中段按住起笔，拖到另一端口或蓝色菱形 T 点；悬停中段优先吸附垂线，松开才落轨
      <span class="me-dot-sep">·</span>
      <kbd>Esc</kbd> 退出
    </div>

    <div class="me-canvas-legend" aria-hidden="true">
      <span><i class="me-legend-port"></i>空闲端口</span>
      <span><i class="me-legend-preview"></i>预览（不落盘）</span>
      <span v-if="tapToolActive"><i class="me-legend-tap"></i>T 口 / 可接驳区段</span>
    </div>
  </div>
  <div class="edit-foot">
    <div class="readout" :class="{ error:noticeIsError }">
      <strong>{{ selectionLabel }}</strong>
      <span role="status" aria-live="polite">{{ notice || alignment?.message || (alignment?.ref ? alignmentHint : '拖动画布平移 · 滚轮缩放 · 选中轨道后可查看属性') }}</span>
      <span v-if="trialWarning" class="trial-warning" data-trial-warning role="status">{{ activeLine.name }} · {{ trialWarning }}</span>
    </div>
    <button v-if="trialWarning" class="btn small" data-manage-line-cars @click="emit('navigate','vehicles')">管理本线小车</button>
    <div v-if="multiSelected && !pending" class="edit-commands">
      <button class="btn small" @click="clearMultiSelection">取消多选</button>
      <button class="btn small danger" data-delete-selection @click="deleteSelected">删除 {{ selectedIds.length }} 段 · Del</button>
    </div>
    <div v-if="selectedModule && !pending" class="edit-commands">
      <button v-if="canChangeSymbol" class="btn small" type="button" data-switch-variant @click="changeSelectedVariant(nextSelectedVariant.key, $event)">切到 {{ nextSelectedVariant.label }} · Tab</button>
      <button v-if="canFlipSelected" class="btn small" type="button" data-flip-transfer @click="flipSelectedTransfer">切轨换侧 · Tab</button>
      <button v-if="selectedDef?.id === 'straight' && !selectedAttachment" class="btn small" data-edit-length @click="editSelectedLength">改轨长</button>
      <button class="btn small ghost" data-delete-selection @click="deleteSelected">{{ deleteLabel }} · Del</button>
      <select v-if="alignment?.candidates.length > 1" v-model="referenceId" aria-label="选择基准直轨" @change="notice=''">
        <option value="">选择基准直轨</option>
        <option v-for="ref in alignment.candidates" :key="ref.id" :value="ref.id">{{ ref.id }} · {{ displayMm(ref.length) }} mm</option>
      </select>
      <template v-if="alignment?.ref">
        <button v-if="!alignment.ref.sameStart" class="btn small" :disabled="!equalPlan?.adjusted || !equalPlan.delta" @click="align('equal')">仅等长</button>
        <button class="btn small" data-align :disabled="!alignment.adjusted || !alignment.delta" @click="align('end')">{{ alignment.ref.sameStart ? '等长对齐' : '对齐自由端' }}</button>
        <button v-if="alignment.closure" class="btn small primary" data-align-close @click="align('close')">{{ alignment.delta ? '对齐并闭合' : '补弯闭合' }}</button>
      </template>
    </div>
  </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import MapMarkerFields from './MapMarkerFields.vue'
import TrackVariantPicker from '../track-models/TrackVariantPicker.vue'
import { changeTrackVariant } from './trackVariants.js'
import SignReference from '../signs/SignReference.vue'
import { mapSnapshot, restoreDeviceSigns } from '../../twin/planSignSession.js'
import { LineProperties } from '../../twin/properties.js'
import LinePanel from './LinePanel.vue'
import { planAlignment } from './straightAlignment.js'
import { rackShuttleRoute, createLineExample } from '../track-models/lineRoutes.js'
import { planTraffic } from '../track-models/lineTraffic.js'
import { insertionReferences, removalImpact, replacementImpact } from './mapEditorReferences.js'
import { withPropertyDraft } from '../../twin/propertyModels.js'
import { motionExample } from '../../motion/example.js'
import { motion, payloads, dirty, saving, current, downloadDesign, snapshot as designSnapshot, createDrawingProject } from '../../twin/editorSession.js'
import { pruneMapPayloads } from '../payloads/mountSettings.js'
import { newLine, lineOf, normalizeLines, bindLineModules, compatibilityError, lineVehicles, bindVehicle, editVehicle, vehiclePart, vehicleMarks, vehicleIssue, DEFAULT_VEHICLE_LINKS, normalizeVehicleLinks } from '../track-models/lineConfig.js'
import { editLines, activeLineId, editSigns, editVehicleLinks, editHistory as history, keepMapBindings, retainedVehicleLines } from './mapDocumentStore.js'
import { retainedMounts } from '../signs/signRegistry.js'
import { emptySigns, keepTargets, signTargets, markerKey } from '../signs/signModel.js'
import { faceKeys, pruneMarks, withMarks } from '../signs/bodyMarks.js'
const AttachmentEditor3D = defineAsyncComponent(() => import('./AttachmentEditor3D.vue'))
const CadImport = defineAsyncComponent(() => import('./cad/CadImport.vue'))
import { attachmentWorldPoint, projectAttachmentOffset, groupRfidGlyphs, pickAttachmentGlyph } from './mapEditorAttachments.js'
import {
  MODULE_LIBRARY,
  getLibraryEntry,
  getTrackSymbol,
  variantRotationOffset,
  getModule,
  resolveParams,
  worldPaths,
  worldPorts,
  MAP_MARKER_KINDS,
  mapMarkerPaths,
  validateMapMarkers,
  lineRfidError,
  buildPortIndex,
  placeModuleAtPortWithFit,
  updateInstanceParamsWithLinkage,
  updateStraightLengthWithOpenPort,
  findAutoClosures,
  autoCloseGap,
  fitStraightToGap,
  createDefaultMap,
  stationWorld,
  straightRiseMm,
  buildRouteFromMap,
  serializeMap,
  parseMap,
  nextInstanceId,
  resizeStraightFreeEnd,
  normalizeTaps,
  worldToLocalPoint,
  tapCandidateRanges,
  previewTapBranch,
  TAP_STATION_CLEARANCE_MM
} from '../track-models/trackRegistry.js'
import {
  pushMapHistory,
  redoMapHistory,
  undoMapHistory
} from './mapEditorHistory.js'
import {
  deleteSavedMap,
  normalizeSavedMapName,
  readSavedMaps,
  saveNamedMap,
  savedMapToInstances
} from './mapEditorPersistence.js'
import {
  TAP_TOOL_ENTRY,
  TAP_TOOL_ID,
  findTapCandidateTarget,
  snapTapStartZ,
  tapBlockingStationOffset,
  tapRailPointWorld
} from './mapEditorTapInteraction.js'
import { updateMapModuleProperties } from './mapEditorProperties.js'
import { planTranslationInsertion } from './mapEditorInsertion.js'
import { flipTransferSide, oppositeTransferEntry, resolveEditorPlacement } from './mapEditorPlacement.js'

const props = defineProps({
  modelValue: { type: Array, required: true },
  // 父级切到 3D 运行时只隐藏本编辑器，不卸载；保留历史，但键盘快捷键必须停用。
  active: { type: Boolean, default: true }
})
const emit = defineEmits(['update:modelValue', 'change', 'cad-preview', 'canvas-state', 'navigate'])

const MIN_SCALE = 0.025
const MAX_SCALE = 3

const stageRef = ref(null)
const panelRef = ref(null)
const panel = ref('')
const focusMode = ref(false)
const keys = [['Ctrl / Shift + 点击','增减本线选中轨段'],['Del','删除选中对象'],['Esc','取消操作或收起面板'],['Ctrl Z','撤销'],['Ctrl Y','重做'],['F','切换专注'],['R','旋转待放件'],['Tab','切换符号变量或横移方向']]
function togglePanel(name) {
  panel.value = panel.value === name ? '' : name
  if (panel.value === 'properties') nextTick(() => {
    const el = panelRef.value
    if (!el) return
    el.scrollTop = 0
    if (window.matchMedia('(max-width: 860px)').matches) el.scrollIntoView({ block: 'nearest' })
  })
}
function toggleFocus() {
  focusMode.value = !focusMode.value
  panel.value = ''
}
watch([panel, focusMode, () => props.active], () => {
  emit('canvas-state', { panel:props.active && panel.value, focus:props.active && focusMode.value, close:()=>{panel.value=''} })
}, { immediate:true })
const svgRef = ref(null)
const size = reactive({ w: 960, h: 600 })
const scale = ref(0.14)
const panX = ref(0)
const panY = ref(0)
const isPanning = ref(false)

const activeLibraryId = ref('straight')
const variantByFamily = reactive({ curve: 'A', rotation: 'A' })
const placementParamsByModule = reactive({})
const placementEntryByLibrary = reactive({})
let entryPointer = false
const fitGap = ref(false)
function setFitGap(enabled) {
  if (enabled) clearPending(false)
  resetAutoTools()
  fitGap.value = enabled
  showNotice(enabled ? '请选择缺口一端的绿色端口，悬停可预览补齐长度。' : '点击绿色端口，按指定长度放置直轨。')
}
const hoverPortKey = ref(null)
const insertionHover = ref(null)
watch(activeLibraryId, () => { insertionHover.value = null })
// Tab 沿用当前预览的实际接入口，移开后恢复轨道库的选口策略。
const previewEntryId = ref('')
watch(hoverPortKey, () => { previewEntryId.value = '' }, { flush: 'sync' })
const selectedIds = ref([])
const selectedId = computed({
  get: () => selectedIds.value.length === 1 ? selectedIds.value[0] : null,
  set: id => { selectedIds.value = id ? [id] : [] }
})
const multiSelected = computed(() => selectedIds.value.length > 1)
const selectedAttachmentKey = ref(null)
const attachmentDialog = ref(null), attachmentChoices = ref([]), nearestKey = ref(null)
const installation = ref(null)
const cadOpen = ref(false)
const attachmentDrag = ref(null)
const notice = ref('')
const noticeIsError = ref(false)
const autoPickMode = ref(false)
const autoPickKeys = ref([])
const autoCandidates = ref([])
const ioOpen = ref(false)
const ioText = ref('')
const ioInput = ref(null)
const ioBaseline = ref('')
const ioChanged = computed(() => ioText.value !== ioBaseline.value)
const ioError = ref('')
const wireState = ref(null)
const resizeState = ref(null)
const pendingLengthEdit = ref(null)
const trackParamDraft = ref(null)
const pending = ref(null)
const tapDragState = ref(null)
const savedMaps = ref([])
const saveNameInput = ref('')
const savedMapsError = ref('')
const savedActiveName = ref('')
const pendingOverwriteName = ref('')
const pendingDeleteName = ref('')

let resizeObserver = null
let hasFit = false
let panState = null
let suppressPortClick = false
let clickGuardTimer = null
// Esc 在按住指针时取消拉线：抑制必须保持到该指针真正松开后的那次 click，
// 不能靠固定毫秒数提前失效，否则停一会儿再松手仍会误落一件模块。
let clickGuardPointerId = null

const activeLine = computed(() => editLines.value.find(line => line.id === activeLineId.value) || editLines.value[0])
const rack = computed(() => activeLine.value.plateId === 'pin-rack')
const inLine = item => lineOf(item) === activeLine.value.id
const lineItems = computed(() => props.modelValue.filter(inLine))
const inactiveLayers = computed(() => props.modelValue.filter(item => !inLine(item)).map(item => ({
  id: item.id, lineId: lineOf(item), color: item.plateId === 'pin-rack' ? '#0d9488' : '#72859d',
  segments: worldPaths(item, { physical: true }).flatMap(solidSegments)
})))
function unavailable(entry) {
  return compatibilityError(entry.moduleId ?? entry.variants[0].moduleId, activeLine.value.plateId)
}
const activeLibraryEntry = computed(() => getLibraryEntry(activeLibraryId.value) || MODULE_LIBRARY[0])
const tapToolActive = computed(() => activeLibraryId.value === TAP_TOOL_ID)
const activeVariants = computed(() => activeLibraryEntry.value.variants || [])
const activeVariant = computed(() => {
  if (!activeVariants.value.length) return null
  return activeVariants.value.find((variant) => variant.key === variantByFamily[activeLibraryEntry.value.id]) || activeVariants.value[0]
})
const activeModuleId = computed(() => activeVariant.value?.moduleId || activeLibraryEntry.value.moduleId)
const activeDef = computed(() => getModule(activeModuleId.value, activeLine.value.plateId))
const gapFitDisabled = computed(() => {
  const slope = placementParamValue('slopeDeg') ?? 0
  return !lineItems.value.length || slope === '' || Number(slope) !== 0
})
const placementConfig = computed(() => resolveEditorPlacement(activeDef.value, fitGap.value ? {} : placementParamsByModule[activeModuleId.value] || {}, {
  entryPortId: fitGap.value ? '' : placementEntryByLibrary[activeLibraryId.value] || '',
  forceExtend: activeModuleId.value === 'straight' && !fitGap.value
}))
const placementPorts = computed(() => activeDef.value && placementConfig.value.ok ? activeDef.value.ports(placementConfig.value.params) : [])
function chooseEntry(event) {
  placementEntryByLibrary[activeLibraryId.value] = event.target.value
  previewEntryId.value = ''
  if (entryPointer) event.target.blur()
  entryPointer = false
}
function placementPortLabel(port) {
  if (!port) return ''
  if (activeLibraryId.value === 'rotation') return { common: '公共口', a: '直行口（A）', b: '分支口（B）' }[port.id]
  return port.label || port.id
}
const selectedModule = computed(() => lineItems.value.find((item) => item.id === selectedId.value) || null)
const selectedItems = computed(() => lineItems.value.filter(item => selectedIds.value.includes(item.id)))
const attachmentLabel = Object.freeze({ rfid: 'RFID', qrcode: '二维码', mark: 'Mark', photoelectric: '传感器' })
const attachmentCount = computed(() => MAP_MARKER_KINDS.reduce((sum, kind) => sum + (selectedModule.value?.markers?.[kind]?.length || 0), 0))
function attachmentLane(kind, marker) {
  if (kind === 'mark' && !rack.value) return 0
  // 缩小时将侧装件与 22 px 的端口拾取区错开，避免点击附件误接新轨。
  const lane = kind === 'mark' ? Math.max(55, 42 / scale.value) : kind === 'photoelectric' ? Math.max(90, 38 / scale.value) : Math.max(35, 25 / scale.value)
  return (marker.side === 'right' ? 1 : -1) * lane
}
function openInstallation(kind) {
  installation.value = { kind }
}
const attachmentGlyphs = computed(() => {
  const items = []
  for (const instance of lineItems.value) {
    const check = validateMapMarkers(instance)
    if (!check.markers) continue
    for (const kind of MAP_MARKER_KINDS) {
      for (const marker of check.markers[kind]) {
        const dragOffset = attachmentDrag.value?.instanceId === instance.id && attachmentDrag.value.kind === kind && attachmentDrag.value.markerId === marker.id
          ? attachmentDrag.value.offset
          : marker.offset
        const lane = attachmentLane(kind, marker)
        const point = attachmentWorldPoint(instance, { ...marker, offset: dragOffset }, lane)
        if (!point) continue
        const anchor = marker.anchor || getModule(instance.moduleId, instance.plateId).railPlate.mounts[kind].anchor
        const screen = worldToScreen(point.x, point.z)
        const key = `${instance.id}:${kind}:${marker.id}`
        const cx = screen.x + point.tangentZ * lane * scale.value
        const cz = screen.y - point.tangentX * lane * scale.value
        items.push({ key, instanceId: instance.id, kind, kindLabel: attachmentLabel[kind], marker, anchor, cx, cz, x: screen.x, z: screen.y, angle: point.angle * 180 / Math.PI })
      }
    }
  }
  return items
})
const attachmentGroups = computed(() => groupRfidGlyphs(attachmentGlyphs.value))
const selectedDef = computed(() => (selectedModule.value ? getModule(selectedModule.value.moduleId, selectedModule.value.plateId) : null))
const selectedParams = computed(() => selectedDef.value ? resolveParams(selectedDef.value, selectedModule.value?.params) : {})
const selectedRotationOffset = computed(() => variantRotationOffset(selectedModule.value?.moduleId))
const selectedDegrees = computed(() => {
  const radians = (selectedModule.value?.rot || 0) - selectedRotationOffset.value
  return Number(((radians * 180 / Math.PI % 360 + 360) % 360).toFixed(3)) % 360
})
const selectedSymbol = computed(() => getTrackSymbol(selectedModule.value?.moduleId))
const selectedFormLabel = computed(() => selectedSymbol.value?.variant.label || '')
const nextSelectedVariant = computed(() => selectedSymbol.value &&
  nextVariant(selectedSymbol.value.family.variants, selectedSymbol.value.variant.key))

const portIndex = computed(() => buildPortIndex(lineItems.value))
const selectedPorts = computed(() => portIndex.value.entries
  .filter((entry) => entry.instance.id === selectedId.value)
  .map((entry) => ({ ...entry, peer: portIndex.value.links.get(entry.key) || null })))
const selectedPortSummary = computed(() => `${selectedPorts.value.length} 个 · ${selectedPorts.value.filter((entry) => !entry.peer).length} 个空闲`)
const anchorChoices = computed(() => {
  const ends = selectedPorts.value.filter(e => e.peer && ['in','out'].includes(e.portId))
  if (ends.length !== 2) return []
  const horizontal = Math.abs(ends[0].world.x - ends[1].world.x) >= Math.abs(ends[0].world.z - ends[1].world.z)
  const axis = horizontal ? 'x' : 'z'
  const sides = horizontal ? ['左','右'] : ['上','下']
  return ends.sort((a,b) => a.world[axis] - b.world[axis]).map((e,i) => ({ ...e, side:sides[i] }))
})
const freePortCount = computed(() => portIndex.value.free.length)
// 空 T 口只供显式 T 工具重连/复用，不参与普通自动闭合与“点选两个端口”。
const ordinaryFreePortCount = computed(() => portIndex.value.free.filter((entry) => entry.port?.tap !== true).length)
const freePortMap = computed(() => new Map(portIndex.value.free.map((entry) => [entry.key, entry])))
const selectedTapInfo = computed(() => {
  const instance = selectedModule.value
  if (!instance || selectedDef.value?.id !== 'straight') return { total: 0, attached: 0, empty: 0 }
  const taps = normalizeTaps(instance)
  const empty = taps.filter((tap) => !portIndex.value.links.has(`${instance.id}:${tap.portId}`)).length
  return { total: taps.length, attached: taps.length - empty, empty }
})
const tapRailCandidates = computed(() => (tapToolActive.value ? tapCandidateRanges(lineItems.value) : []))
const assembled = computed(() => rack.value ? rackShuttleRoute(lineItems.value) : buildRouteFromMap(lineItems.value))
const canClosePorts = computed(() => lineItems.value.length > 1 && ordinaryFreePortCount.value >= 2)
const closureHint = computed(() => {
  if (!freePortCount.value) return '本线端口已全部配对。'
  if (!ordinaryFreePortCount.value) return '仅剩 T 接驳口，请用「T 形支线」继续连接。'
  return '闭合需要不同轨段上的两个普通空闲端口。'
})
const trialWarning = computed(() => {
  if (!lineItems.value.length) return ''
  const plan = planTraffic({ line: activeLine.value, items: lineItems.value, route: assembled.value, vehicleLinks: editVehicleLinks.value })
  const reasons = plan.blocked.map(car => car.id + ' ' + car.reason)
  if (plan.trialError) reasons.unshift(plan.trialError)
  return reasons.join('。')
})
const lineStatus = computed(() => {
  if (!lineItems.value.length) return '空线路'
  if (!assembled.value) return rack.value ? '待接通' : '待闭合'
  if (trialWarning.value) return '已接通 · 查看试运行提示'
  if (rack.value) return '可往返'
  return freePortCount.value || routedModuleCount.value < lineItems.value.length ? '可运行局部环' : '已完整闭合'
})
const routedModuleCount = computed(() => {
  if (!assembled.value) return 0
  return new Set(assembled.value.steps.map((step) => step.instanceId)).size
})
const loopStatus = computed(() => {
  if (!assembled.value) return '未闭合'
  const length = Math.round(assembled.value.length)
  if (freePortCount.value) return `局部环 · ${length} mm · 仍有 ${freePortCount.value} 空闲口`
  if (routedModuleCount.value < lineItems.value.length) return `局部环 ${length} mm（${routedModuleCount.value}/${lineItems.value.length} 件）`
  return `已完整闭合 · ${length} mm`
})
const loopCoverageNote = computed(() => {
  if (freePortCount.value) return `；目标缺口之外仍有 ${freePortCount.value} 个空闲端口，全图未闭合。`
  if (assembled.value && routedModuleCount.value < lineItems.value.length) return '；全图端口已配对，当前行车路线只取其中一条局部环。'
  return '。'
})
const autoPickHint = computed(() => {
  if (!autoPickMode.value) return ''
  if (!autoPickKeys.value.length) return `请点选第 1 个空闲端口（画布绿色圆环，共 ${ordinaryFreePortCount.value} 个）。`
  const first = autoPickKeys.value[0]
  return `已选第 1 个端口 ${autoPortLabel(first)}；请再点选另一个空闲端口，系统会立即尝试闭合。`
})
const paletteHint = computed(() => {
  if (autoPickMode.value) return `自动闭合点选中：${autoPickHint.value}`
  if (tapToolActive.value) return '已选「T 形支线」：从空闲端口或淡蓝直轨中段按住，拖到另一端口或蓝色菱形 T 点，松开才落轨；沿中段拖动会优先吸附垂线（如 m3 中段 → m5 中段）。Esc 退出工具。'
  if (pending.value) return `待放件「${pendingDefName.value}」未吸附：移动鼠标定位，R 旋转 90°，点击画布放置，Esc 取消。`
  if (!modelValueLength.value) return '空图起点：已准备待放件，移动鼠标定位，R 旋转 90°，点击画布放首件；也可点「＋ 待放件」重新开始。'
  if (!freePortCount.value) return '当前没有空闲端口，可点轨道改参数、拖端口拉线或删除模块；也可点「＋ 待放件」添加未吸附模块。'
  if (!ordinaryFreePortCount.value) return `当前只有 ${freePortCount.value} 个空闲 T 接驳口：请用「T 形支线」工具继续连接，或选中主轨清理空 T；自动闭合不会把 T 口当普通端口。`
  const def = activeDef.value
  if (activeVariants.value.length) {
    return `已选「${def?.uiKind || activeLibraryEntry.value.uiKind}」· ${activeVariant.value?.label || ''}：悬停绿色空闲端口预览，Tab 立即切换 A/B，点击才落轨；从端口拖到另一端口可拉线闭合。`
  }
  if (activeLibraryId.value === 'straight' && !fitGap.value) {
    return `已选「${def?.name || ''}」：点击绿色端口放置 ${placementConfig.value.params?.length} mm 直轨。需要补满时，选择「自动补齐缺口」。`
  }
  if (activeModuleId.value === 'translation') {
    return '已选「平移切轨」：移到直轨中段查看插入预览，点击确认；也可悬停绿色空闲端口按原方式放置。'
  }
  if (def?.kind === 'lift') {
    return '已选「载车提升切轨」：沿轨方向默认上位直通，点击空闲端口吸附放置。正常拼装、预览与运行都不会自动升降；升降动作可到「部件库」查看。'
  }
  if (def?.kind === 'endTransfer') {
    return '已选「端头单条切轨」：默认停在 1 号位（局部 −X），点击绿色空闲端口吸附放置；运行时载车横移到 2 号位后反向驶出。'
  }
  return `已选「${def?.name || ''}」：点击绿色空闲端口吸附放置；从端口拖到另一空闲端口可拉线闭合；也可点「＋ 待放件」自由放置。`
})

const modelValueLength = computed(() => lineItems.value.length)
const canUndo = computed(() => history.value.past.length > 0)
const canRedo = computed(() => history.value.future.length > 0)
const referenceId = ref('')
const selectedAttachment = computed(() => selectedAttachmentKey.value && attachmentGlyphs.value.find(a => a.instanceId === selectedId.value && a.key === selectedAttachmentKey.value))
const canEditShape = computed(() => !selectedAttachment.value && !pending.value && !autoPickMode.value &&
  !tapToolActive.value && !tapDragState.value && !wireState.value && !resizeState.value && !attachmentDrag.value)
const canFlipSelected = computed(() => canEditShape.value && !!selectedDef.value?.sidePairs && selectedPorts.value.some(p => p.peer))
const canChangeSymbol = computed(() => canEditShape.value && !!nextSelectedVariant.value)
const deleteLabel = computed(() => selectedAttachment.value ? '删除' + selectedAttachment.value.kindLabel : '删除' + (selectedDef.value?.uiKind || '轨道'))
const selectionLabel = computed(() => {
  if (pending.value) return '待放件 · Esc 取消'
  if (multiSelected.value) {
    const straights = selectedItems.value.filter(item => item.moduleId === 'straight')
    const total = straights.reduce((sum, item) => sum + Number(item.params.length), 0)
    return '已选 ' + selectedItems.value.length + ' 段' + (straights.length ? ' · 直轨合计 ' + displayMm(total) + ' mm' : '')
  }
  if (selectedAttachment.value) return selectedAttachment.value.kindLabel + ' · ' + selectedAttachment.value.marker.id
  const item = selectedModule.value
  if (!item) return activeLine.value.name + ' · ' + lineItems.value.length + ' 件轨道'
  return item.id + ' · ' + (item.name || selectedDef.value.name) + (item.params?.length ? ' · ' + displayMm(item.params.length) + ' mm' : '')
})
const alignment = computed(() => {
  if (!props.active || rack.value || selectedModule.value?.moduleId !== 'straight' || selectedAttachment.value || pending.value ||
      wireState.value || tapToolActive.value || resizeState.value || autoPickMode.value || attachmentDrag.value) return null
  return planAlignment(lineItems.value,selectedId.value,referenceId.value,props.modelValue)
})
const equalPlan = computed(() => alignment.value?.ref && !alignment.value.ref.sameStart ?
  planAlignment(lineItems.value,selectedId.value,referenceId.value,props.modelValue,true) : null)
const previewPaths = computed(() => alignment.value?.closure?.added.flatMap(item=>worldPaths(item)) || [])
const alignmentHint = computed(() => {
  const {ref,delta,closure} = alignment.value
  const diff = delta ? (delta>0?'延长 ':'缩短 ') + displayMm(Math.abs(delta)) + ' mm' : '已对齐'
  return '基准 ' + ref.id + ' · ' + displayMm(ref.length) + ' mm · ' + (ref.sameStart ? diff : '固定端错开，可分别等长或对齐') +
    (closure ? ' · 预览补 ' + (closure.added.length-1) + ' 个弯轨和 ' + displayMm(closure.length) + ' mm 直轨' : '')
})
function align(action) {
  const plan = action==='equal' ? equalPlan.value : alignment.value
  const close = action==='close'
  if (!plan?.adjusted || (close ? !plan.closure : !plan.delta)) return
  const label = close ? '对齐并闭合' : action==='equal' ? '直轨等长' : plan.ref.sameStart ? '等长对齐' : '对齐自由端'
  if (!commit(close ? plan.closure.items : plan.adjusted,label)) return
  clearPreview()
  showNotice(label + '完成 · ' + displayMm(plan.length) + ' mm' + (close ? ' · 全线贯通，0 个空闲端口' : '') + ' · Ctrl+Z 撤销')
}
const pendingDefName = computed(() => {
  const def = activeDef.value
  if (!def) return activeLibraryEntry.value?.uiKind || '模块'
  return activeVariant.value ? activeLibraryEntry.value.uiKind + ' · ' + activeVariant.value.label : def.name
})
const pendingDegrees = computed(() => {
  const deg = Math.round((((pending.value?.rot || 0) * 180 / Math.PI) % 360 + 360) % 360)
  return deg
})

function displayMm(value, digits = 3) {
  if (!Number.isFinite(value)) return '—'
  const rounded = Number(value.toFixed(digits))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function showNotice(text) {
  notice.value = text
  noticeIsError.value = false
}

function showError(text) {
  notice.value = text
  noticeIsError.value = true
}

function recordPayloadChange() {
  history.value = pushMapHistory(history.value, snapshot(), '修改负载装配')
  showNotice('负载装配已更新。')
}
function saveVehicleLinks(draft) {
  const next = normalizeVehicleLinks(draft)
  const key = JSON.stringify(next)
  if (key === JSON.stringify(editVehicleLinks.value ?? DEFAULT_VEHICLE_LINKS)) return
  // 仅改关联，不走换车清理逻辑。原车型、标识、负载和变量绑定均留在原车上。
  history.value = pushMapHistory(history.value, snapshot(), '修改轨道与车型关联')
  editVehicleLinks.value = key === JSON.stringify(DEFAULT_VEHICLE_LINKS) ? undefined : next
  showNotice('轨道与车型关联已应用，请保存方案。')
}
function saveVehicles(id, cars) {
  const line = editLines.value.find(l => l.id === id)
  if (!line) return false
  const previous = new Map(lineVehicles(line).map(car => [car.id, car]))
  const vehicles = cars.map(car => editVehicle(previous.get(car.id), car, line.plateId))
  if (JSON.stringify(lineVehicles(line)) === JSON.stringify(vehicles)) return true
  const lines = editLines.value.map(l => l === line ? { id, ...new LineProperties(l), vehicles } : l)
  if (!commitDocument(props.modelValue, '修改本线小车', editSigns.value, lines)) return false
  showNotice(line.name + ' 已更新，共 ' + cars.length + ' 辆车。')
  return true
}
function applyBodyMarks(next) {
  if (commitDocument(props.modelValue, '配置车身标识', withMarks(editSigns.value, next))) {
    showNotice('车身标识已应用，试运行时可查看。请保存地图或导出 JSON。')
  }
}
function snapshot(entry) {
  return { ...mapSnapshot(entry?.snapshot.deviceSigns?.keys), instances: props.modelValue }
}
function applyProperties(target, draft) {
  const next = withPropertyDraft(motion.value, target, draft)
  const removed = Object.keys(motion.value?.bindings || {}).filter(key => !next.bindings[key])
  if (removed.length && !window.confirm('删除属性将同时移除本方案的 ' + removed.length + ' 个变量绑定，继续吗？')) return false
  applyMotionSettings(next)
  showNotice('属性已应用。保存方案后同步项目同型号属性。')
  return true
}
function applyMotionSettings(value) {
  history.value = pushMapHistory(history.value, snapshot(), '修改运行属性')
  motion.value = value
}
function selectLine(id, keepPlacement = false) {
  if (!editLines.value.some(line => line.id === id)) return
  cancelWire(false)
  cancelResize(false)
  cancelTapDrag(false)
  resetAutoTools()
  cancelPointerEdits()
  hoverPortKey.value = selectedId.value = selectedAttachmentKey.value = null
  pending.value = pendingLengthEdit.value = installation.value = attachmentDrag.value = null
  activeLibraryId.value = 'straight'
  if (!keepPlacement) {
    delete placementParamsByModule.straight
    placementEntryByLibrary.straight = ''
  }
  activeLineId.value = id
  notice.value = ''
  nextTick(() => {
    if (props.active && !lineItems.value.length && !pending.value) armPending(undefined, true)
  })
}
function changeLine({ action, name, plateId, partId, liveDelay }) {
  const current = activeLine.value
  const lines = editLines.value
  if (action === 'add') {
    const line = newLine(lines, plateId, name, partId)
    line.liveDelay = liveDelay ?? 0
    commitDocument(props.modelValue, '新增线路', editSigns.value, [...lines, line], line.id)
  } else if (action === 'remove' && lines.length > 1) {
    const remaining = lines.filter(line => line !== current)
    commitDocument(props.modelValue.filter(item => !inLine(item)), '移除线路', editSigns.value, remaining, remaining[0].id)
  } else if (action === 'edit') {
    liveDelay ??= current.liveDelay ?? 0
    if (current.plateId === plateId && current.name === name) {
      if ((current.liveDelay ?? 0) === liveDelay) return
      // 仅修改画面时间，保留现有几何、未完成的点位绑定和负载配置。
      history.value = pushMapHistory(history.value, snapshot(), '修改直播延时')
      editLines.value = lines.map(line => line === current ? { ...line, liveDelay } : line)
      showNotice(current.name + ' 直播延时已设为 ' + liveDelay + ' 秒，请保存方案。')
      return
    }
    if (lineItems.value.length && current.plateId !== plateId) return showError('已有轨道的线路不能直接变更板型。')
    const vehicles = current.plateId === plateId ? lineVehicles(current)
      : lineVehicles(current).map(car => bindVehicle(car.id, vehiclePart(car, current.plateId).id, car.liveSource))
    const edited = { id: current.id, name, plateId, liveDelay, vehicles }
    if (commitDocument(props.modelValue, '修改线路', editSigns.value, lines.map(line => line === current ? edited : line), edited.id)) {
      const blocked = vehicles.filter(car => vehicleIssue(car, plateId, editVehicleLinks.value))
      if (blocked.length) showError('已保留原车型，' + blocked.map(car => car.id).join('、') + ' 暂不能在本线运行。请在小车管理中核对。')
    }
  }
}
function commitDocument(items, label, signs, lines = editLines.value, current, nextMotion = motion.value) {
  let next, normalized
  try {
    normalized = normalizeLines(lines)
    next = bindLineModules(items, normalized)
    const duplicate = lineRfidError(next)
    if (duplicate) throw new Error(duplicate)
  } catch (err) { showError(err.message); return false }
  history.value = pushMapHistory(history.value, snapshot(), label)
  // 只让留在原线路、原板型且未换型的车继承旧负载和变量。
  let retained = normalized
  if (lines !== editLines.value) {
    retained = retainedVehicleLines(editLines.value, normalized)
    editLines.value = normalized
    payloads.value = pruneMapPayloads(payloads.value, retained)
  }
  if (signs.bodyMarks) {
    const valid = new Map(vehicleMarks(normalized).map(car => [car.id, faceKeys(car.kind)]))
    signs = withMarks(signs, pruneMarks(signs.bodyMarks, f => valid.get(f.vehicle)?.includes(f.face)))
  }
  const targets = signTargets(next, undefined, normalized)
  editSigns.value = keepTargets(signs, [...targets,...retainedMounts(signs.boards,normalized)])
  motion.value = keepMapBindings(nextMotion, retained, targets)
  if (current) selectLine(current)
  emit('update:modelValue', next)
  emit('change', next)
  return true
}
function loadDocument(items, label, signs, lines = [newLine()], vehicleLinks) {
  if (saving.value) {
    showError('方案正在保存，请稍后再替换地图。')
    return false
  }
  const impact = replacementImpact(payloads.value, motion.value)
  if (dirty.value || impact.length || editSigns.value.boards.length) {
    const detail = impact.length ? '将清空' + impact.join('、') + '。' : ''
    const unsaved = dirty.value ? '当前方案有未保存的修改。' : ''
    if (!window.confirm(unsaved + '「' + label + '」会替换当前地图、线路和信息牌。' + detail +
      '可用 Ctrl+Z 撤销。如需保留完整方案，请取消并先导出完整草稿。继续吗？')) return false
  }
  const first = lines[0].id
  const normalized = items.map(item => ({ ...item, lineId: item.lineId ?? first }))
  if (!commitDocument(normalized, label, signs, lines, first)) return false
  editVehicleLinks.value = vehicleLinks
  // 整图替换时同名车和轨段可能已经换了设备，禁止沿用旧点表绑定。
  const models = motion.value?.properties?.models
  motion.value = models?.length ? { delay:0, bindings:{}, properties:{version:1,models,instances:[]} } : undefined
  payloads.value = {}
  return true
}
function commit(next, label = '编辑地图', nextMotion = motion.value, nextSigns = editSigns.value) {
  const { id: lineId, plateId } = activeLine.value
  const updated = next.map(item => ({ ...item, lineId, plateId }))
  for (const item of updated) {
    if (!item.markers) continue
    const { error } = validateMapMarkers(item)
    if (error) { showError(error); return false }
  }
  const byId = new Map(updated.map(item => [item.id, item]))
  const merged = []
  for (const item of props.modelValue) {
    if (!inLine(item)) merged.push(item)
    else if (byId.has(item.id)) {
      merged.push(byId.get(item.id))
      byId.delete(item.id)
    }
  }
  return commitDocument([...merged, ...byId.values()], label, nextSigns, editLines.value, undefined, nextMotion)
}
function applyHistorySnapshot({ instances, signs, lines, vehicleLinks, current, motion: savedMotion, payloads: savedPayloads, deviceSigns }, message) {
  restoreDeviceSigns(deviceSigns)
  motion.value = savedMotion
  payloads.value = savedPayloads ?? {}
  const keepPlacement = current === activeLine.value.id && lines.find(line => line.id === current)?.plateId === activeLine.value.plateId
  editLines.value = lines
  editVehicleLinks.value = vehicleLinks
  editSigns.value = signs
  const selected = selectedId.value
  selectLine(current, keepPlacement)
  selectedId.value = instances.some(item => item.id === selected && inLine(item)) ? selected : null
  emit('update:modelValue', instances)
  emit('change', instances)
  showNotice(message)
}

function undo(event) {
  if (wireState.value || resizeState.value || tapDragState.value) {
    showNotice('请先松开或按 Esc 取消当前拖拽，再撤销。')
    return
  }
  const result = undoMapHistory(history.value, snapshot(history.value.past.at(-1)))
  if (!result.changed) {
    showNotice('没有可撤销的编辑。')
    return
  }
  history.value = result.history
  applyHistorySnapshot(result.snapshot, `已撤销「${result.label}」；按 Ctrl+Y 或点「重做」可恢复。`)
  releasePointerFocus(event)
}

function redo(event) {
  if (wireState.value || resizeState.value || tapDragState.value) {
    showNotice('请先松开或按 Esc 取消当前拖拽，再重做。')
    return
  }
  const result = redoMapHistory(history.value, snapshot(history.value.future[0]))
  if (!result.changed) {
    showNotice('没有可重做的编辑。')
    return
  }
  history.value = result.history
  applyHistorySnapshot(result.snapshot, `已重做「${result.label}」。`)
  releasePointerFocus(event)
}

// ---------- 模块库、形态与预览 ----------

function releasePointerFocus(event) {
  // 鼠标点选模块/形态后把焦点还给页面，随后悬停端口按 Tab 才会进入变体切换情境；
  // 键盘激活（detail === 0）不释放焦点，保证控件内的原生 Tab / Shift+Tab 导航。
  if (event?.detail > 0 && event.currentTarget instanceof HTMLElement) event.currentTarget.blur()
}

function chooseLibrary(entry, event) {
  if (unavailable(entry)) return showError(unavailable(entry))
  cancelPointerEdits()
  resetAutoTools()
  cancelTapDrag(false)
  activeLibraryId.value = entry.id
  if (entry.variants && !variantByFamily[entry.id]) variantByFamily[entry.id] = 'A'
  hoverPortKey.value = null
  releasePointerFocus(event)
}

function activateLibrary(id, event) {
  const entry = getLibraryEntry(id)
  if (!entry) return
  cancelWire(false)
  cancelResize(false)
  resetAutoTools()
  pending.value = null
  chooseLibrary(entry, event)
  showNotice(`已选择「${entry.uiKind}」；点击下方空闲端口的接入按钮，或在画布悬停绿色端口预览后点击。`)
}

function setVariant(key, event) {
  if (!activeVariants.value.some((variant) => variant.key === key)) return
  // 自动选口时只在第一次悬停求最优接入口。连续切换始终从同一端面预览。
  if (isPlacementContext.value) previewEntryId.value = activePreview.value?.result?.pose.entryPortId || previewEntryId.value
  variantByFamily[activeLibraryEntry.value.id] = key
  const variant = activeVariant.value
  if (variant) showNotice(`已切换为 ${variant.label}：${variant.hint}。`)
  releasePointerFocus(event)
}

function chooseTapTool(event) {
  if (rack.value) return
  cancelWire(false)
  cancelResize(false)
  cancelTapDrag(false)
  resetAutoTools()
  pending.value = null
  hoverPortKey.value = null
  activeLibraryId.value = TAP_TOOL_ID
  showNotice('已选择「T 形支线」工具：从绿色端口或淡蓝直轨中段按住拖到另一端，松开才落轨；Esc 退出。')
  releasePointerFocus(event)
}

function leaveTapTool(notify = true) {
  cancelTapDrag(false)
  activeLibraryId.value = 'straight'
  hoverPortKey.value = null
  if (notify) showNotice('已退出 T 形支线工具，返回直轨；地图、配对与历史均保持原样。')
}

function nextVariant(variants, current) {
  const index = variants.findIndex((variant) => variant.key === current)
  return variants[(index + 1) % variants.length]
}

function changeSelectedVariant(key, event) {
  if (!canChangeSymbol.value) return
  releasePointerFocus(event)
  const change = changeTrackVariant(lineItems.value, selectedId.value, key, motion.value)
  if (!change.ok) return showError(change.message)
  if (!change.changed || !commit(change.instances, '切换符号变量', change.motion)) return
  resetAutoTools()
  clearPreview()
  showNotice(change.message)
}

function placementParamValue(key) {
  return placementParamsByModule[activeModuleId.value]?.[key] ?? activeDef.value?.params?.[key]?.default
}

function onPlacementParamInput(key, value) {
  // 移到绿色端口时 SVG 会重绘，必须在失焦前保存输入，空值也不能回退到旧长度。
  const id = activeModuleId.value
  placementParamsByModule[id] = { ...placementParamsByModule[id], [key]: value }
  const config = placementConfig.value
  if (!config.ok) return showError(config.message)
  showNotice(id === 'straight' ? '下一段直轨 ' + displayMm(config.params.length) + ' mm，悬停端口预览。' : '下一件轨道将使用当前参数。')
}

function computePlacement(targetKey, entryPortId = '') {
  const def = activeDef.value
  if (!def) return null
  const config = placementConfig.value
  if (!config.ok) return { def, result: { status: 'rejected', message: config.message } }
  const options = entryPortId ? { ...config.options, entryPortId } : config.options
  const result = placeModuleAtPortWithFit(def.id, config.params, targetKey, lineItems.value, options)
  if (fitGap.value && result.status === 'placed') {
    return { def, result: { status:'rejected', message:'没有可唯一补齐的同轴对端。要分段铺轨，请选择「按指定长度」。' } }
  }
  let gapHint = ''
  let overrun = false
  if (result.status === 'placed' && result.analysis?.candidates.length === 1) {
    const remaining = result.analysis.candidates[0].length - result.params.length
    overrun = !result.targetClosed && remaining < 0
    gapHint = result.targetClosed ? '接通对端' : overrun
      ? '超出缺口 ' + displayMm(-remaining) + ' mm'
      : '还剩 ' + displayMm(remaining) + ' mm'
  }
  return { def, result, gapHint, overrun }
}

const isPlacementContext = computed(() => (
  !!activeDef.value
  && !autoPickMode.value
  && !pending.value
  && !wireState.value
  && !resizeState.value
  && !tapToolActive.value
  && !tapDragState.value
  && !!hoverPortKey.value
  && freePortMap.value.has(hoverPortKey.value)
))

const activePreview = computed(() => {
  if (!isPlacementContext.value) return null
  const computedPlacement = computePlacement(hoverPortKey.value, previewEntryId.value)
  if (!computedPlacement) return null
  const { def, result } = computedPlacement
  if (result.status !== 'fitted' && result.status !== 'placed') {
      return { error: result.message || '无法在该端口计算吸附姿态。', variant: activeVariant.value || { key: def.id, label: def.name } }
  }
  const pose = result.pose
  const instance = {
    id: '__variant-placement-preview__',
    moduleId: def.id,
    name: def.name,
    params: { ...result.params },
    x: pose.x,
    y: pose.y,
    z: pose.z,
    rot: pose.rot,
    station: null
  }
  return {
    result,
    instance,
    ports: def.sidePairs || activeVariant.value ? worldPorts(instance).filter(p => p.id !== pose.entryPortId) : [],
    guide: transferGuide(instance),
    entryLabel: placementPortLabel(placementPorts.value.find(p => p.id === pose.entryPortId)),
    paths: worldPaths(instance, { physical: true }),
    gapHint: computedPlacement.gapHint,
    overrun: computedPlacement.overrun,
    variant: activeVariant.value || { key: def.id, label: def.name }
  }
})

const insertionActive = computed(() => props.active && activeModuleId.value === 'translation' && placementConfig.value.ok &&
  !pending.value && !wireState.value && !resizeState.value && !tapDragState.value && !attachmentDrag.value && !autoPickMode.value)

function planInsertion(id, point) {
  const result = planTranslationInsertion(lineItems.value, id, point, placementConfig.value.params, props.modelValue)
  if (!result.ok) return result
  try {
    const original = lineItems.value.find(item => item.id === id)
    const refs = insertionReferences(original, result.pieces, editSigns.value, motion.value)
    return { ...result, ...refs }
  } catch (error) {
    return { ok: false, status: 'rejected', message: error.message }
  }
}
const insertionPreview = computed(() => {
  const target = insertionHover.value
  if (!target || !insertionActive.value) return null
  const result = planInsertion(target.instanceId, target.point)
  return {
    ...result,
    straightId: target.instanceId,
    paths: result.ok ? result.pieces.flatMap((piece) => worldPaths(piece, { physical: true })) : [],
    branchPorts: result.ok ? worldPorts(result.transfer).filter((port) => port.id === 'b-rear' || port.id === 'b-front') : []
  }
})

const nextTransferEntry = computed(() => {
  if (!isPlacementContext.value || !placementConfig.value.ok || freePortMap.value.get(hoverPortKey.value)?.tap) return null
  const current = activePreview.value?.result?.pose.entryPortId || previewEntryId.value || placementConfig.value.options.entryPortId || activeDef.value.entryPort
  return oppositeTransferEntry(activeDef.value, current)
})

function flipSelectedTransfer(event) {
  if (!canFlipSelected.value) return
  releasePointerFocus(event)
  const change = flipTransferSide(lineItems.value, selectedId.value)
  if (!change.ok) return showError(change.message)
  if (!commit(change.instances, '切轨换侧')) return
  resetAutoTools()
  clearPreview()
  showNotice(change.message)
}

const pendingRotation = computed(() => (pending.value?.rot || 0) + variantRotationOffset(activeModuleId.value))
const pendingGhost = computed(() => {
  const state = pending.value
  const def = activeDef.value
  if (!state || !def || tapToolActive.value) return null
  if (!placementConfig.value.ok) return null
  const instance = {
    id: '__pending-placement-preview__',
    moduleId: def.id,
    name: def.name,
    params: { ...placementConfig.value.params },
    x: state.x,
    y: def.id === 'straight' ? straightRiseMm(placementConfig.value.params) / 2 : 0,
    z: state.z,
    rot: pendingRotation.value,
    station: null
  }
  return { instance, paths: worldPaths(instance, { physical: true }), label: pendingDefName.value }
})

const wirePreview = computed(() => {
  const state = wireState.value
  if (!state?.moving) return null
  const fromEntry = portIndex.value.entries.find((entry) => entry.key === state.fromKey)
  if (!fromEntry) return null
  const fromScreen = worldToScreen(fromEntry.world.x, fromEntry.world.z)
  const from = { sx: fromScreen.x, sy: fromScreen.y }
  const targetEntry = state.targetKey && state.targetKey !== state.fromKey ? freePortMap.value.get(state.targetKey) : null
  const pointer = state.pointerWorld || { x: fromEntry.world.x, z: fromEntry.world.z }
  const targetScreen = targetEntry ? worldToScreen(targetEntry.world.x, targetEntry.world.z) : worldToScreen(pointer.x, pointer.z)
  const to = { sx: targetScreen.x, sy: targetScreen.y }
  if (!targetEntry) return { from, to, status: 'idle', paths: [], summary: '', error: '' }
  // 只用于预览：纯函数 autoCloseGap 不改入参；确认/松开时在 finishWire 用同一输入再次计算后才提交。
  const result = autoCloseGap(lineItems.value, state.fromKey, state.targetKey)
  if (result.status !== 'closed') {
    return { from, to, status: 'rejected', paths: [], result, summary: '', error: result.message || '这两个端口无法用当前自动闭合规则接驳。' }
  }
  const changed = new Set([...(result.changedIds || []), result.addedInstance?.id, result.repairedInstanceId].filter(Boolean))
  const previewInstances = result.instances.filter((instance) => changed.has(instance.id))
  const paths = previewInstances.flatMap((instance) => worldPaths(instance))
  const summary = result.mode === 'shorten'
    ? `自动缩短 ${result.repairedInstanceId || result.changedIds?.[0] || '直轨'} 至 ${displayMm(result.length ?? result.newLength)} mm，保留已连端`
    : `将补入直轨，长 ${displayMm(result.length)} mm（${result.mode === 'coaxial' ? '同轴直连' : '斜接演示补段'}）`
  return { from, to, status: 'closed', paths, result, summary, error: '' }
})

const resizePreview = computed(() => {
  const state = resizeState.value
  if (!state?.moved || !state.preview) return null
  if (state.preview.status === 'resized' && state.preview.changed) {
    return { paths: worldPaths(state.preview.replacement), result: state.preview }
  }
  return { paths: [], result: state.preview }
})

const tapPreview = computed(() => {
  const state = tapDragState.value
  if (!state?.moved) return null
  if (!state.target?.raw) return null
  let result
  try {
    result = previewTapBranch(lineItems.value, state.originRaw, state.target.raw)
  } catch (error) {
    return { status: 'rejected', paths: [], result: null, error: error?.message || 'T 形接驳计算失败，地图未改动。' }
  }
  if (result.status !== 'ready') {
    return {
      status: 'rejected',
      paths: [],
      result,
      error: result.message || '无法在该位置生成 T 形接驳支线，地图保持原样。'
    }
  }
  const addedIds = new Set((result.addedInstances || []).map((item) => item.id))
  const previewInstances = result.instances.filter((item) => addedIds.has(item.id))
  return {
    status: 'ready',
    paths: previewInstances.flatMap((instance) => worldPaths(instance)),
    result,
    error: ''
  }
})

const tapLeader = computed(() => {
  const state = tapDragState.value
  if (!state?.moved) return null
  const from = worldToScreen(state.originWorld.x, state.originWorld.z)
  const point = state.target?.world || state.pointerWorld || state.originWorld
  const to = worldToScreen(point.x, point.z)
  return { from: { sx: from.x, sy: from.y }, to: { sx: to.x, sy: to.y } }
})

const tapZones = computed(() => {
  if (!tapToolActive.value) return []
  const state = tapDragState.value
  const zones = []
  for (const candidate of tapRailCandidates.value) {
    const instance = lineItems.value.find((item) => item.id === candidate.instanceId)
    if (!instance) continue
    candidate.ranges.forEach((range, rangeIndex) => {
      const a = tapRailPointWorld(instance, range.lo)
      const b = tapRailPointWorld(instance, range.hi)
      const start = worldToScreen(a.x, a.z)
      const end = worldToScreen(b.x, b.z)
      const raw = state?.target?.raw
      zones.push({
        key: `${candidate.instanceId}:${rangeIndex}`,
        instanceId: candidate.instanceId,
        rangeIndex,
        lo: range.lo,
        hi: range.hi,
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        active: raw?.type === 'tap' && raw.instanceId === candidate.instanceId && state.target.rangeIndex === rangeIndex
      })
    })
  }
  return zones
})

const tapTicks = computed(() => {
  if (!tapToolActive.value) return []
  const state = tapDragState.value
  const rawOrigin = state?.originRaw
  const rawTarget = state?.target?.raw
  const ticks = []
  for (const candidate of tapRailCandidates.value) {
    const instance = lineItems.value.find((item) => item.id === candidate.instanceId)
    if (!instance) continue
    for (const z of candidate.ticks) {
      const world = tapRailPointWorld(instance, z)
      const screen = worldToScreen(world.x, world.z)
      const origin = rawOrigin?.type === 'tap' && rawOrigin.instanceId === candidate.instanceId && Math.abs(rawOrigin.z - z) < 1e-6
      const active = origin || (rawTarget?.type === 'tap' && rawTarget.instanceId === candidate.instanceId && Math.abs(rawTarget.z - z) < 1e-6)
      ticks.push({
        key: `${candidate.instanceId}:${Number(z.toFixed(3))}`,
        sx: screen.x,
        sy: screen.y,
        origin,
        active
      })
    }
  }
  return ticks
})

const resizeHandles = computed(() => {
  if (autoPickMode.value || wireState.value || tapToolActive.value || tapDragState.value) return []
  const links = portIndex.value.links
  const entries = portIndex.value.entries
  const handles = []
  for (const instance of lineItems.value) {
    const def = getModule(instance.moduleId, instance.plateId)
    if (def?.id !== 'straight') continue
    // 只给当前选中的开放直轨显示手柄：端口密集的缺口里多个白点会互相遮挡，
    // 先点选目标直轨再拖它唯一的白点，既避免误拖相邻轨，也保留端口自身的命中区域。
    if (selectedId.value !== instance.id) continue
    const inKey = `${instance.id}:in`
    const outKey = `${instance.id}:out`
    const freeKeys = [inKey, outKey].filter((key) => !links.has(key))
    if (freeKeys.length !== 1) continue
    const entry = entries.find((item) => item.key === freeKeys[0])
    if (!entry) continue
    const screen = worldToScreen(entry.world.x, entry.world.z)
    const dx = entry.dir.dirX
    const dz = entry.dir.dirZ
    handles.push({
      key: `resize-${instance.id}`,
      instanceId: instance.id,
      portKey: entry.key,
      portId: entry.portId,
      label: instance.name || def.name || instance.id,
      sx: screen.x + dx * 38,
      sy: screen.y + dz * 38,
      dirX: dx,
      dirZ: dz,
      length: resolveParams(def, instance.params).length,
      min: def.params.length.min,
      max: def.params.length.max
    })
  }
  return handles
})

function clearPreview() {
  hoverPortKey.value = null
}

function onPortEnter(entry) {
  if (tapToolActive.value) {
    if (!tapDragState.value) hoverPortKey.value = entry.key
    return
  }
  if (autoPickMode.value || pending.value || wireState.value || resizeState.value) return
  hoverPortKey.value = entry.key
}

function onPortLeave(key) {
  if (hoverPortKey.value === key) hoverPortKey.value = null
}

function releaseSvgCapture(pointerId) {
  try {
    svgRef.value?.releasePointerCapture(pointerId)
  } catch {
    // 指针捕获可能已由浏览器释放。
  }
}

function onPortClick(entry) {
  if (suppressPortClick) {
    clearPortClickGuard()
    return
  }
  if (tapToolActive.value) return
  if (entry.port?.tap) return
  handlePortActivate(entry)
}

function extendBranch(entry, event) {
  activateLibrary('straight', event)
  handlePortActivate(entry)
}

function handlePortActivate(entry, entryPortId = '') {
  if (tapToolActive.value || entry.port?.tap) return
  if (autoPickMode.value) {
    pickAutoPort(entry.key)
    return
  }
  const computedPlacement = computePlacement(entry.key, entryPortId)
  if (!computedPlacement) return
  const { def, result } = computedPlacement
  if (result.status !== 'fitted' && result.status !== 'placed') {
    showError(result.message || '无法在该端口放置模块，地图未改动。')
    return
  }
  const pose = result.pose
  const instance = {
    id: nextInstanceId(props.modelValue),
    moduleId: def.id,
    name: def.name,
    params: { ...result.params },
    x: pose.x,
    y: pose.y,
    z: pose.z,
    rot: pose.rot,
    station: null
  }
  if (def.defaultMarkers) instance.markers = def.defaultMarkers(instance.params)
  autoCandidates.value = []
  autoPickKeys.value = []
  pending.value = null
  selectedId.value = instance.id
  hoverPortKey.value = null
  if (!commit([...lineItems.value, instance], '端口放置模块')) return
  fitGap.value = false
  if (computedPlacement.gapHint) {
    showNotice('已接入 ' + displayMm(result.params.length) + ' mm 直轨，' + computedPlacement.gapHint + '。')
  } else showNotice(result.message)
}

// ---------- 待放件、端口拉线与直轨自由端手柄 ----------

function pointerWorldFromEvent(event) {
  const rect = svgRef.value?.getBoundingClientRect()
  if (!rect) return { x: 0, z: 0 }
  const sx = event.clientX - rect.left
  const sy = event.clientY - rect.top
  return { x: (sx - panX.value) / scale.value, z: (sy - panY.value) / scale.value }
}

function viewCenterWorld() {
  return { x: (size.w / 2 - panX.value) / scale.value, z: (size.h / 2 - panY.value) / scale.value }
}

function armPending(event, auto = false) {
  fitGap.value = false
  if (tapDragState.value) {
    showError('请先松开或按 Esc 取消当前 T 形支线拖拽，再准备待放件。')
    return
  }
  if (autoPickMode.value) resetAutoTools()
  if (wireState.value || resizeState.value) {
    showError('请先松开或按 Esc 取消当前拖拽，再准备待放件。')
    return
  }
  const def = activeDef.value
  if (!def) return
  const origin = viewCenterWorld()
  pending.value = { x: origin.x, z: origin.z, rot: 0, auto: !!auto }
  hoverPortKey.value = null
  showNotice(`已准备「${pendingDefName.value}」，点按画布放置，拖动平移，R 旋转，Esc 取消。`)
  releasePointerFocus(event)
}

function clearPending(notify = true) {
  if (!pending.value) return
  pending.value = null
  if (notify) showNotice('已取消待放件；地图与历史均未改变。')
}

function togglePending(event) {
  if (tapToolActive.value) {
    cancelTapDrag(false)
    activeLibraryId.value = 'straight'
    hoverPortKey.value = null
  }
  if (pending.value) clearPending(true)
  else armPending(event)
  releasePointerFocus(event)
}

function rotatePending() {
  if (!pending.value) return
  pending.value = { ...pending.value, rot: (pending.value.rot + Math.PI / 2) % (Math.PI * 2) }
  showNotice(`待放件已旋转 90°，当前朝 ${pendingDegrees.value}°；仍未放入地图。`)
}

function placePending() {
  const state = pending.value
  const def = activeDef.value
  if (!state || !def) return
  if (!placementConfig.value.ok) {
    showError(placementConfig.value.message)
    return
  }
  const params = { ...placementConfig.value.params }
  const instance = {
    id: nextInstanceId(props.modelValue),
    moduleId: def.id,
    name: def.name,
    params,
    x: state.x,
    y: def.id === 'straight' ? straightRiseMm(params) / 2 : 0,
    z: state.z,
    rot: pendingRotation.value,
    station: null
  }
  if (def.defaultMarkers) instance.markers = def.defaultMarkers(params)
  const placedDegrees = Math.round((state.rot * 180) / Math.PI) % 360
  pending.value = null
  hoverPortKey.value = null
  selectedId.value = instance.id
  if (!commit([...lineItems.value, instance], '放置待放件')) return
  showNotice(`已放置未吸附待放件「${def.name}」于 (${displayMm(state.x)}, ${displayMm(state.z)})，旋转 ${placedDegrees}°；未参与端口配对，可继续用端口拉线或拖自由端调整。`)
}

function onPortPointerDown(entry, event) {
  if (event.button !== 0 || autoPickMode.value || wireState.value || resizeState.value || tapDragState.value) return
  if (tapToolActive.value) {
    startTapDrag(
      { type: 'port', key: entry.key },
      { x: entry.world.x, z: entry.world.z },
      autoPortLabel(entry.key),
      event
    )
    return
  }
  // 普通工具绝不把空 T 接驳口当成可拉线的普通端口。
  if (entry.port?.tap) return
  // 指针捕获会清空悬停状态。普通点按仍需按最后一次预览的接入口落轨。
  const entryPortId = entry.key === hoverPortKey.value ? previewEntryId.value : ''
  pending.value = null
  hoverPortKey.value = null
  clearPortClickGuard()
  wireState.value = {
    pointerId: event.pointerId,
    fromKey: entry.key,
    entryPortId,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
    moving: false,
    targetKey: null,
    pointerWorld: { x: entry.world.x, z: entry.world.z }
  }
  try {
    svgRef.value?.setPointerCapture(event.pointerId)
  } catch {
    // 合成 pointer 事件可能不可捕获；仍可通过 svg 上的 pointermove/up 完成拉线。
  }
}

function wireTargetAt(clientX, clientY) {
  const element = typeof document !== 'undefined' && document.elementFromPoint ? document.elementFromPoint(clientX, clientY) : null
  const portElement = element?.closest?.('[data-port-key]')
  let key = portElement?.getAttribute('data-port-key') || null
  const state = wireState.value
  if (key && state && key === state.fromKey) key = null
  if (key) {
    const directEntry = freePortMap.value.get(key)
    if (!directEntry || directEntry.port?.tap) key = null
  }
  if (key) return key
  // 圆环命中略宽松：若指针距离另一个空闲端口中心 28px 内，也视为瞄准该端口。
  const rect = svgRef.value?.getBoundingClientRect()
  if (!rect) return null
  const px = clientX - rect.left
  const py = clientY - rect.top
  let best = null
  let bestDistance = 28
  for (const entry of freePortMap.value.values()) {
    if (state && entry.key === state.fromKey) continue
    if (entry.port?.tap) continue
    const screen = worldToScreen(entry.world.x, entry.world.z)
    const distance = Math.hypot(screen.x - px, screen.y - py)
    if (distance < bestDistance) {
      bestDistance = distance
      best = entry.key
    }
  }
  return best
}

function moveWire(event) {
  const state = wireState.value
  if (!state || event.pointerId !== state.pointerId) return
  const dx = event.clientX - state.startX
  const dy = event.clientY - state.startY
  if (!state.moving && Math.hypot(dx, dy) < 6) return
  state.moving = true
  const pointer = pointerWorldFromEvent(event)
  state.pointerWorld = { x: pointer.x, z: pointer.z }
  state.targetKey = wireTargetAt(event.clientX, event.clientY)
  hoverPortKey.value = null
}

function clearPortClickGuard() {
  if (clickGuardTimer) clearTimeout(clickGuardTimer)
  clickGuardTimer = null
  clickGuardPointerId = null
  suppressPortClick = false
}

function guardClickAfterDrag(pointerId = null) {
  if (clickGuardTimer) clearTimeout(clickGuardTimer)
  clickGuardTimer = null
  suppressPortClick = true
  clickGuardPointerId = pointerId
  if (pointerId === null) {
    clickGuardTimer = setTimeout(clearPortClickGuard, 80)
  }
}

function releasePortClickGuardAfterPointerUp(event) {
  if (clickGuardPointerId === null || event.pointerId !== clickGuardPointerId) return
  clickGuardPointerId = null
  if (clickGuardTimer) clearTimeout(clickGuardTimer)
  // pointerup 之后浏览器才派发 click；留一个短窗口吞掉它，再恢复端口点击。
  clickGuardTimer = setTimeout(clearPortClickGuard, 80)
}

function cancelWire(notify = true) {
  const state = wireState.value
  if (!state) return
  wireState.value = null
  releaseSvgCapture(state.pointerId)
  guardClickAfterDrag(state.pointerId)
  if (notify && state.moving) showNotice('已取消端口拉线预览；地图、配对与历史均保持原样。')
}

function finishWire(event, cancelled = false) {
  const state = wireState.value
  if (!state || (event && event.pointerId !== state.pointerId)) return
  if (!cancelled && event && state.moving) state.targetKey = wireTargetAt(event.clientX, event.clientY)
  const wasMoved = state.moving
  const fromKey = state.fromKey
  const targetKey = state.targetKey
  wireState.value = null
  releaseSvgCapture(state.pointerId)
  guardClickAfterDrag()
  if (cancelled) {
    if (wasMoved) showNotice('已取消端口拉线预览；地图、配对与历史均保持原样。')
    return
  }
  if (!wasMoved) {
    // 捕获后浏览器可能把 click 重定向到 svg；普通点按在 pointerup 直接按原端口语义处理，click 由 guard 去重。
    const entry = portIndex.value.entries.find((item) => item.key === fromKey)
    if (entry) handlePortActivate(entry, state.entryPortId)
    return
  }
  if (!targetKey) {
    showNotice('已取消端口拉线；未放到目标端口，地图保持原样。')
    return
  }
  const result = autoCloseGap(lineItems.value, fromKey, targetKey, { id: nextInstanceId(props.modelValue) })
  if (result.status !== 'closed') {
    showError(result.message || '两端无法自动闭合，地图未改动；可按 Esc 取消或改选朝向彼此的空闲端口。')
    return
  }
  resetAutoTools()
  hoverPortKey.value = null
  autoCandidates.value = []
  selectedId.value = result.addedInstance?.id || result.repairedInstanceId || result.changedIds?.[0] || null
  if (!commit(result.instances, result.mode === 'shorten' ? '拉线自动缩短闭合' : '端口拉线闭合')) return
  showNotice(result.message)
}

function beginResize(handle, event) {
  if (event.button !== 0 || autoPickMode.value || wireState.value || resizeState.value) return
  const instance = lineItems.value.find((item) => item.id === handle.instanceId)
  const def = instance ? getModule(instance.moduleId, instance.plateId) : null
  if (!instance || def?.id !== 'straight') return
  pending.value = null
  hoverPortKey.value = null
  clearPortClickGuard()
  const length = resolveParams(def, instance.params).length
  resizeState.value = {
    pointerId: event.pointerId,
    instanceId: instance.id,
    startX: event.clientX,
    startY: event.clientY,
    startLength: length,
    axisX: handle.dirX,
    axisZ: handle.dirZ,
    desiredLength: length,
    moved: false,
    preview: { status: 'resized', changed: false, oldLength: length, newLength: length, message: '' }
  }
  try {
    svgRef.value?.setPointerCapture(event.pointerId)
  } catch {
    // 合成事件可能不可捕获；svg 的 pointermove/up 仍然处理拖拽。
  }
}

function moveResize(event) {
  const state = resizeState.value
  if (!state || event.pointerId !== state.pointerId) return
  const dx = event.clientX - state.startX
  const dy = event.clientY - state.startY
  if (!state.moved && Math.hypot(dx, dy) < 3) return
  state.moved = true
  const screenDelta = dx * state.axisX + dy * state.axisZ
  const projectionSq = state.axisX ** 2 + state.axisZ ** 2
  const rawLength = state.startLength + screenDelta / (scale.value * projectionSq)
  state.desiredLength = rawLength
  // 实时预览与松开落定调用同一个纯函数；冲突/顶出工位时纯函数不改原图。
  state.preview = resizeStraightFreeEnd(lineItems.value, state.instanceId, rawLength)
}

function cancelResize(notify = true) {
  const state = resizeState.value
  if (!state) return
  resizeState.value = null
  releaseSvgCapture(state.pointerId)
  if (notify && state.moved) showNotice('已取消拖拽直轨自由端；原长度、位置和连接保持原样。')
}

function finishResize(event, cancelled = false) {
  const state = resizeState.value
  if (!state || (event && event.pointerId !== state.pointerId)) return
  resizeState.value = null
  releaseSvgCapture(state.pointerId)
  if (cancelled) {
    if (state.moved) showNotice('已取消拖拽直轨自由端；原长度、位置和连接保持原样。')
    return
  }
  if (!state.moved) return
  const result = resizeStraightFreeEnd(lineItems.value, state.instanceId, state.desiredLength)
  if (result.status !== 'resized') {
    showError(result.message)
    return
  }
  if (!result.changed) {
    showNotice(result.message)
    return
  }
  selectedId.value = result.replacement.id
  hoverPortKey.value = null
  if (!commit(result.instances, '拖动调整直轨长度')) return
  showNotice(result.message)
}

// ---------- T 形接驳支线：显式工具、连续区段起笔、拖到端点/中段后一次提交 ----------

function startTapDrag(originRaw, originWorld, originLabel, event) {
  pending.value = null
  hoverPortKey.value = null
  clearPortClickGuard()
  const pointer = pointerWorldFromEvent(event)
  tapDragState.value = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
    originRaw,
    originWorld: { x: originWorld.x, z: originWorld.z },
    originLabel,
    pointerWorld: { x: pointer.x, z: pointer.z },
    target: null
  }
  try {
    svgRef.value?.setPointerCapture(event.pointerId)
  } catch {
    // 合成事件可能不可捕获；svg 的 pointermove/up 仍然处理整个拖拽。
  }
}

function onTapZonePointerDown(zone, event) {
  if (event.button !== 0 || !tapToolActive.value || wireState.value || resizeState.value || tapDragState.value) return
  const instance = lineItems.value.find((item) => item.id === zone.instanceId)
  const candidate = tapRailCandidates.value.find((item) => item.instanceId === zone.instanceId)
  if (!instance || !candidate) return
  const local = worldToLocalPoint(instance, pointerWorldFromEvent(event))
  const snapped = snapTapStartZ(
    candidate,
    { lo: zone.lo, hi: zone.hi },
    local.z,
    { scale: scale.value, tickSnapPx: 8 }
  )
  const world = tapRailPointWorld(instance, snapped.z)
  startTapDrag(
    { type: 'tap', instanceId: instance.id, z: snapped.z },
    world,
    `${instance.name || instance.id} · T @ ${displayMm(snapped.z, 2)} mm`,
    event
  )
}

function tapOriginInstanceId(raw) {
  if (!raw) return null
  if (raw.type === 'tap') return raw.instanceId || null
  return freePortMap.value.get(raw.key)?.instance?.id
    || portIndex.value.entries.find((entry) => entry.key === raw.key)?.instance?.id
    || null
}

function tapPortTargetAt(clientX, clientY, state) {
  const rect = svgRef.value?.getBoundingClientRect()
  if (!rect) return null
  const px = clientX - rect.left
  const py = clientY - rect.top
  const originInstanceId = tapOriginInstanceId(state.originRaw)
  let best = null
  let bestDistance = 28
  for (const entry of portIndex.value.free) {
    if (originInstanceId && entry.instance.id === originInstanceId) continue
    const screen = worldToScreen(entry.world.x, entry.world.z)
    const distance = Math.hypot(screen.x - px, screen.y - py)
    if (distance < bestDistance) {
      bestDistance = distance
      best = {
        raw: { type: 'port', key: entry.key },
        instanceId: entry.instance.id,
        world: { x: entry.world.x, z: entry.world.z },
        label: autoPortLabel(entry.key),
        portKey: entry.key,
        via: 'port'
      }
    }
  }
  return best
}

function resolveTapTargetAt(clientX, clientY, state) {
  // 端口优先：紧邻端口的命中范围更宽松（28px），避免被周围的刻度或连续区段截走。
  const portTarget = tapPortTargetAt(clientX, clientY, state)
  if (portTarget) return portTarget
  const pointerWorld = pointerWorldFromEvent({ clientX, clientY })
  const originInstanceId = tapOriginInstanceId(state.originRaw)
  // 刻度是区段内的提示点：从端口起笔并落在刻度上时，仍应准确取该刻度。
  // 仅当指针确实落在目标刻度附近才吸附；空白处或邻近另一端时仍按连续投影求垂足。
  const candidates = tapRailCandidates.value
  const svgRect = svgRef.value?.getBoundingClientRect()
  let nearestTick = null
  let nearestTickDistance = 7
  if (svgRect) {
    const px = clientX - svgRect.left
    const py = clientY - svgRect.top
    for (const candidate of candidates) {
      if (candidate.instanceId === originInstanceId) continue
      for (const z of candidate.ticks) {
        const point = tapRailPointWorld(
          lineItems.value.find((item) => item.id === candidate.instanceId),
          z
        )
        const screen = worldToScreen(point.x, point.z)
        const distance = Math.hypot(screen.x - px, screen.y - py)
        if (distance <= nearestTickDistance) {
          nearestTickDistance = distance
          nearestTick = { candidate, z }
        }
      }
    }
  }
  if (nearestTick) {
    const hit = findTapCandidateTarget({
      instances: lineItems.value,
      candidates: [nearestTick.candidate],
      pointerWorld: tapRailPointWorld(
        lineItems.value.find((item) => item.id === nearestTick.candidate.instanceId),
        nearestTick.z
      ),
      originWorld: state.originWorld,
      excludeInstanceId: originInstanceId,
      scale: scale.value,
      hitHalfPx: 18,
      edgeTolerancePx: 6
    })
    if (hit) return { ...hit, z: nearestTick.z, raw: { type: 'tap', instanceId: hit.instanceId, z: nearestTick.z }, via: 'tap' }
  }
  const hit = findTapCandidateTarget({
    instances: lineItems.value,
    candidates: tapRailCandidates.value,
    pointerWorld,
    originWorld: state.originWorld,
    excludeInstanceId: originInstanceId,
    scale: scale.value,
    hitHalfPx: 18,
    edgeTolerancePx: 6
  })
  if (!hit) return null
  return { ...hit, via: 'tap' }
}

function moveTapDrag(event) {
  const state = tapDragState.value
  if (!state || event.pointerId !== state.pointerId) return
  const dx = event.clientX - state.startX
  const dy = event.clientY - state.startY
  if (!state.moved && Math.hypot(dx, dy) < 6) return
  state.moved = true
  const pointer = pointerWorldFromEvent(event)
  state.pointerWorld = { x: pointer.x, z: pointer.z }
  state.target = resolveTapTargetAt(event.clientX, event.clientY, state)
  hoverPortKey.value = null
}

function cancelTapDrag(notify = true) {
  const state = tapDragState.value
  if (!state) return
  tapDragState.value = null
  releaseSvgCapture(state.pointerId)
  guardClickAfterDrag(state.pointerId)
  if (notify) {
    showNotice(state.moved
      ? '已取消 T 形支线预览；地图、配对与历史均保持原样。'
      : '已结束 T 形支线拖拽；未改动地图。')
  }
}

function finishTapDrag(event, cancelled = false) {
  const state = tapDragState.value
  if (!state || (event && event.pointerId !== state.pointerId)) return
  if (!cancelled && event && state.moved) {
    state.target = resolveTapTargetAt(event.clientX, event.clientY, state)
  }
  const wasMoved = state.moved
  const originRaw = state.originRaw
  const target = state.target
  tapDragState.value = null
  releaseSvgCapture(state.pointerId)
  guardClickAfterDrag()
  if (cancelled) {
    if (wasMoved) showNotice('已取消 T 形支线预览；地图、配对与历史均保持原样。')
    return
  }
  if (!wasMoved) {
    showNotice('T 形支线：请按住起点拖到另一端口或淡蓝直轨中段后松开；单击不会放置或修改地图。')
    return
  }
  if (!target?.raw) {
    showNotice('未命中可接驳端口或直轨中段，已取消 T 形支线；地图与历史保持原样。')
    return
  }
  // 实时预览与松手落定使用同一个纯规划函数和同一对端点；只在这里提交一次。
  const result = previewTapBranch(lineItems.value, originRaw, target.raw, { id: nextInstanceId(props.modelValue) })
  if (result.status !== 'ready') {
    showError(result.message || '无法在该位置生成 T 形接驳支线，地图保持原样。')
    return
  }
  selectedId.value = result.branchId || result.addedInstances?.[0]?.id || null
  hoverPortKey.value = null
  if (!commit(result.instances, 'T 形接驳支线')) return
  showNotice(result.message)
}

// ---------- 键盘：预览优先，仅在有可切换操作时消费裸 Tab ----------

function eventElement(target) {
  if (!target) return null
  return target.nodeType === 1 ? target : target.parentElement || null
}

function isNativeControl(target) {
  const element = eventElement(target)
  if (!element?.closest) return false
  return !!element.closest('input, textarea, select, button, a[href], summary, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"], [role="spinbutton"], [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="option"], [role="tab"]')
}

function isTextEntry(target) {
  const element = eventElement(target)
  if (!element?.closest) return false
  return !!element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]')
}

function cancelPointerEdits() {
  if (panState) finishPan(panState, true)
  if (attachmentDrag.value) finishAttachmentDrag(attachmentDrag.value, true)
  insertionHover.value = null
}

function clearMultiSelection() {
  selectedId.value = null
  showNotice('已取消多选。')
}

function cancelCanvasAction(event) {
  const attachment = !!attachmentDrag.value
  const translation = activeModuleId.value === 'translation' && !autoPickMode.value && !wireState.value && !resizeState.value && !tapDragState.value
  if (!attachment && !translation && !pending.value) return false
  event.preventDefault()
  cancelPointerEdits()
  if (attachment) showNotice('已取消附件拖动，里程未改变。')
  else if (translation) {
    pending.value = null
    activeLibraryId.value = 'straight'
    clearPreview()
    showNotice('已退出平移切轨工具，可点选轨道。')
  } else clearPending(true)
  return true
}

function onWindowKeydown(event) {
  if (!props.active || event.isComposing || installation.value || cadOpen.value || document.querySelector('dialog[open]')) return
  if (event.target?.closest?.('.sidebar, .topbar, .design-bar')) return
  if (!event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase()==='f' && !isTextEntry(event.target)) {
    if (!event.repeat) toggleFocus()
    event.preventDefault()
    return
  }
  if (event.key === 'Escape') {
    if (isTextEntry(event.target)) return
    if (cancelCanvasAction(event)) return
    if (panState) cancelPointerEdits()
    if (wireState.value) {
      event.preventDefault()
      cancelWire(true)
      return
    }
    if (resizeState.value) {
      event.preventDefault()
      cancelResize(true)
      return
    }
    if (tapDragState.value) {
      event.preventDefault()
      cancelTapDrag(true)
      return
    }
    if (tapToolActive.value) {
      event.preventDefault()
      leaveTapTool(true)
      return
    }
    if (autoPickMode.value) {
      resetAutoTools()
      hoverPortKey.value = null
      event.preventDefault()
      showNotice('已退出端口点选闭合；点击「点选两个端口」可重新开始。')
      return
    }
    if (pendingLengthEdit.value) {
      pendingLengthEdit.value = null
      showNotice('已取消改长，原连接保持。')
      event.preventDefault()
      return
    }
    if (fitGap.value) {
      setFitGap(false)
      event.preventDefault()
      return
    }
    if (multiSelected.value) {
      clearPreview()
      clearMultiSelection()
      event.preventDefault()
      return
    }
    if (hoverPortKey.value || activePreview.value) {
      clearPreview()
      event.preventDefault()
      showNotice('已退出轨道预览；再次悬停空闲端口可继续。')
      return
    }
    if (panel.value) panel.value = ''
    else if (focusMode.value) toggleFocus()
    else { selectedId.value = selectedAttachmentKey.value = null; notice.value = '' }
    return
  }
  // 输入框、文本框、下拉框与可编辑区内的撤销/重做/删除/旋转保留原生语义。
  if (isTextEntry(event.target)) return
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const key = event.key.toLowerCase()
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault()
      undo(event)
      return
    }
    if (key === 'y' || (key === 'z' && event.shiftKey)) {
      event.preventDefault()
      redo(event)
      return
    }
  }
  if (event.key === 'Delete') {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    deleteSelected()
    return
  }
  if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'r') {
    if (isNativeControl(event.target) || !pending.value || wireState.value || resizeState.value || tapDragState.value) return
    event.preventDefault()
    event.stopPropagation()
    rotatePending()
    return
  }
  if (event.key !== 'Tab') return
  // Shift+Tab、输入框、表单与其他控件永远走浏览器原生焦点导航。
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || isNativeControl(event.target)) return
  if (wireState.value || resizeState.value || tapDragState.value || autoPickMode.value || tapToolActive.value || attachmentDrag.value || isPanning.value) return
  const variant = activeVariants.value.length && (pending.value || isPlacementContext.value)
  const side = nextTransferEntry.value
  const selected = !hoverPortKey.value && (canFlipSelected.value || canChangeSymbol.value) && (event.target === document.body || event.target === svgRef.value)
  if (!variant && !side && !selected) return
  event.preventDefault()
  event.stopPropagation()
  if (event.repeat) return
  if (variant) setVariant(nextVariant(activeVariants.value, activeVariant.value.key).key)
  else if (side) previewEntryId.value = side
  else if (canChangeSymbol.value) changeSelectedVariant(nextSelectedVariant.value.key)
  else flipSelectedTransfer()
}

// ---------- 自动闭合 ----------

function autoPortLabel(key) {
  const entry = portIndex.value.entries.find((item) => item.key === key)
  return entry ? `${entry.instance.name || entry.instance.id}:${entry.portId}` : key
}

function resetAutoTools() {
  fitGap.value = false
  autoPickMode.value = false
  autoPickKeys.value = []
  autoCandidates.value = []
}

function toggleAutoPick() {
  if (!autoPickMode.value && !canClosePorts.value) return
  fitGap.value = false
  if (autoPickMode.value) {
    resetAutoTools()
    hoverPortKey.value = null
    showNotice('已取消端口点选；选择模块后悬停绿色空闲端口仍可预览/放置。')
    return
  }
  if (tapToolActive.value) {
    cancelTapDrag(false)
    activeLibraryId.value = 'straight'
  }
  autoPickMode.value = true
  autoPickKeys.value = []
  autoCandidates.value = []
  hoverPortKey.value = null
  pending.value = null
  showNotice('已进入端口点选闭合：请依次点击两个空闲端口，系统会自动适配长度或缩短略超长的已接直轨。')
}

function pickAutoPort(key) {
  if (!autoPickKeys.value.length) {
    autoPickKeys.value = [key]
    autoCandidates.value = []
    showNotice(`已选第 1 个端口 ${autoPortLabel(key)}；请再点选另一个空闲端口。`)
    return
  }
  const first = autoPickKeys.value[0]
  if (first === key) {
    showNotice(`${autoPortLabel(key)} 已是第 1 个端口，请点选另一个空闲端口。`)
    return
  }
  autoPickKeys.value = [first, key]
  applyAutoClose(first, key)
}

function applyAutoClose(fromKey, toKey) {
  const result = autoCloseGap(lineItems.value, fromKey, toKey, { id: nextInstanceId(props.modelValue) })
  if (result.status !== 'closed') {
    autoPickKeys.value = []
    showError(result.message || '两端无法自动闭合，地图未改动。请改选朝向彼此的空闲端口。')
    return
  }
  resetAutoTools()
  hoverPortKey.value = null
  pending.value = null
  if (!commit(result.instances, result.mode === 'shorten' ? '自动缩短并闭合' : '自动闭合端口')) return
  let focusId = null
  if (result.addedInstance) focusId = result.addedInstance.id
  else focusId = result.repairedInstanceId || result.changedIds?.[0] || null
  if (focusId) selectedId.value = focusId
  showNotice(result.message)
}

function closeReadyGap() {
  if (!canClosePorts.value) return
  const scan = findAutoClosures(lineItems.value)
  if (scan.status === 'ready' || scan.status === 'ambiguous') {
    if (tapToolActive.value) leaveTapTool(false)
    resetAutoTools()
    pending.value = null
  }
  if (scan.status === 'ready') {
    applyAutoClose(scan.candidates[0].fromKey, scan.candidates[0].toKey)
    return
  }
  if (scan.status === 'ambiguous') {
    autoCandidates.value = scan.candidates
    showNotice(`找到 ${scan.candidates.length} 个可闭合目标，未自动改动地图；请从列表中点选一个，或改为「点选两个端口」。`)
    return
  }
  const ordinaryFree = ordinaryFreePortCount.value
  autoCandidates.value = []
  const detail = ordinaryFree === 2 && scan.rejected.length === 1 ? ` ${scan.rejected[0].message}` : ''
  showError(`有 ${ordinaryFree} 个普通空闲端口，但没有可自动闭合的端口对。两端需分属不同轨道、同层并朝向缺口（补段 1–6000 mm、偏转不超过 30°；已单端接好的直轨越过目标不超过 30 mm 可自动缩短）。${detail} 可点「点选两个端口」检查具体原因，或先调整 / 删除明显错位的轨道。`)
}

// ---------- 选中模块属性 ----------

function onMarkersChange({ markers, label }) {
  const instance = selectedModule.value
  if (!instance) return
  const existingIds = new Set(MAP_MARKER_KINDS.flatMap((kind) => (instance.markers?.[kind] || []).map((marker) => marker.id)))
  const replacement = { ...instance }
  if (markers) replacement.markers = markers
  else delete replacement.markers
  pending.value = null
  if (!commit(lineItems.value.map((item) => item.id === instance.id ? replacement : item), label)) return
  const added = MAP_MARKER_KINDS.flatMap((kind) => (markers?.[kind] || []).filter((marker) => !existingIds.has(marker.id)).map((marker) => ({ kind, marker }))).at(-1)
  if (added) selectedAttachmentKey.value = `${instance.id}:${added.kind}:${added.marker.id}`
  showNotice(`${label}；仅保存到当前地图，不触发设备或行车动作。`)
}

function selectAttachment(attachment) {
  notice.value = ''
  noticeIsError.value = false
  selectedId.value = attachment.instanceId
  selectedAttachmentKey.value = attachment.key
}

function editRfid(instanceId, markerId) {
  const owner = props.modelValue.find(item => item.id === instanceId)
  if (owner && !inLine(owner)) selectLine(lineOf(owner))
  selectAttachment({ instanceId, key: [instanceId, 'rfid', markerId].join(':') })
  openInstallation()
}

function clearAttachmentChoices() {
  // 原生 close 事件是异步的，快速再次点选时不能清空已经重新打开的候选。
  if (!attachmentDialog.value?.open) attachmentChoices.value = []
}

function chooseAttachment(item) {
  attachmentDialog.value.close()
  selectAttachment(item)
  openInstallation()
}

function beginAttachmentDrag(target, event) {
  if (event.button !== 0 || pending.value || wireState.value || resizeState.value || tapDragState.value) return
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svgRef.value.getScreenCTM().inverse())
  const { nearest: attachment, choices } = pickAttachmentGlyph(attachmentGlyphs.value, attachmentGroups.value, target, point.x, point.y)
  if (choices.length > 1) {
    attachmentChoices.value = choices
    nearestKey.value = attachment.key
    attachmentDialog.value.showModal()
    nextTick(() => {
      const closest = attachmentDialog.value?.querySelector('[aria-current]')
      closest?.focus()
      closest?.scrollIntoView({ block: 'center' })
    })
    return
  }
  selectAttachment(attachment)
  const instance = lineItems.value.find((item) => item.id === attachment.instanceId)
  if (!instance) return
  const path = mapMarkerPaths(instance).find(item => item.id === attachment.marker.pathId)
  if (!path) return
  const plate = getModule(instance.moduleId, instance.plateId).railPlate
  attachmentDrag.value = {
    limits: plate.range(path.lengthMm, attachment.kind),
    pointerId: event.pointerId,
    key: attachment.key,
    instanceId: attachment.instanceId,
    kind: attachment.kind,
    markerId: attachment.marker.id,
    lane: attachmentLane(attachment.kind, attachment.marker),
    startX: event.clientX, startY: event.clientY,
    pathId: attachment.marker.pathId,
    startOffset: attachment.marker.offset,
    offset: attachment.marker.offset,
    moved: false
  }
  try { svgRef.value?.setPointerCapture(event.pointerId) } catch { /* 合成指针无捕获能力时仍由 SVG 接收移动 */ }
}

function moveAttachmentDrag(event) {
  const state = attachmentDrag.value
  if (!state || event.pointerId !== state.pointerId) return
  const instance = lineItems.value.find((item) => item.id === state.instanceId)
  if (!instance) return
  if (!state.moved && Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 4) return
  const projection = projectAttachmentOffset(instance, state.pathId, pointerWorldFromEvent(event), state.lane)
  if (!projection) return
  state.offset = Math.max(state.limits.min, Math.min(state.limits.max, Number(projection.offset.toFixed(6))))
  state.moved ||= Math.abs(state.offset - state.startOffset) > 0.05
}

function finishAttachmentDrag(event, cancelled) {
  const state = attachmentDrag.value
  if (!state || event.pointerId !== state.pointerId) return
  attachmentDrag.value = null
  try { svgRef.value?.releasePointerCapture(event.pointerId) } catch { /* 指针可能已由浏览器释放 */ }
  if (cancelled) return
  if (!state.moved) return openInstallation()
  const instance = lineItems.value.find((item) => item.id === state.instanceId)
  const check = instance && validateMapMarkers(instance)
  if (!instance || !check?.markers) return
  const markers = Object.fromEntries(MAP_MARKER_KINDS.map((kind) => [kind, check.markers[kind].map((marker) =>
    kind === state.kind && marker.id === state.markerId ? { ...marker, offset: state.offset } : { ...marker }
  )]))
  const replacement = { ...instance, markers }
  if (!commit(lineItems.value.map((item) => item.id === instance.id ? replacement : item), `拖动${attachmentLabel[state.kind]}安装位置`)) return
  showNotice(`${attachmentLabel[state.kind]}「${state.markerId}」已吸附到轨道安装路径，沿轨里程 ${displayMm(state.offset)} mm。`)
}

function selectModule(id) {
  if (!lineItems.value.some((instance) => instance.id === id)) return
  selectedAttachmentKey.value = null
  notice.value = ''
  noticeIsError.value = false
  selectedId.value = id
  nextTick(() => { if (panelRef.value) panelRef.value.scrollTop = 0 })
}

function onModulePointerDown(id, event) {
  if (event.button !== 0 || event.isPrimary === false || panState || attachmentDrag.value) return
  if (pending.value) return onCanvasPointerDown(event)
  const target = lineItems.value.find(item => item.id === id)
  if (!target || tapToolActive.value || autoPickMode.value || wireState.value || resizeState.value || tapDragState.value) return
  if (event.ctrlKey || event.metaKey || event.shiftKey) {
    if (activeModuleId.value === 'translation') activeLibraryId.value = 'straight'
    selectedAttachmentKey.value = null
    selectedIds.value = selectedIds.value.includes(id)
      ? selectedIds.value.filter(other => other !== id) : [...selectedIds.value, id]
    insertionHover.value = null
    showNotice(multiSelected.value ? 'Ctrl 或 Shift 点击增减选择，Esc 取消，Del 批量删除。' : '')
    return
  }
  if (insertionActive.value && target.moduleId === 'straight') {
    // 捕获指针，在画布通用拖动阈值内松手才提交切轨。
    insertionHover.value = { instanceId: id, point: pointerWorldFromEvent(event) }
    onCanvasPointerDown(event, id)
    return
  }
  selectModule(id)
}

function insertAt(id, event) {
  insertionHover.value = null
  if (!insertionActive.value) return
  const result = planInsertion(id, pointerWorldFromEvent(event))
  if (!result.ok) return showError(result.message)
  if (!commit(result.instances, '直轨中段插入平移切轨', result.motion, result.signs)) return
  selectedAttachmentKey.value = null
  selectedId.value = result.transfer.id
  showNotice('已插入平移切轨，A 线保持贯通，B 线两端留空。按 Ctrl+Z 可撤销。')
}

function applySelectedProperties(updates, label) {
  const instance = selectedModule.value
  if (!instance) return false
  const result = updateMapModuleProperties(lineItems.value, instance.id, updates)
  if (!result.ok) {
    showError(result.message)
    return false
  }
  if (result.changed) {
    pending.value = null
    autoCandidates.value = []
    autoPickKeys.value = []
    hoverPortKey.value = null
    if (!commit(result.instances, label)) return
  }
  showNotice(result.message)
  return true
}

function onNameChange(event) {
  const oldValue = selectedModule.value?.name || selectedDef.value?.name || ''
  if (!applySelectedProperties({ name: event.target.value }, '修改模块名称')) event.target.value = oldValue
}

function onGeometryChange(key, event) {
  const oldValue = key === 'rot' ? selectedDegrees.value : displayMm(selectedModule.value?.[key])
  const property = key === 'rot' ? 'rotationDeg' : key
  const value = event.target.value
  const raw = key === 'rot' && value !== '' ? (Number(value) + selectedRotationOffset.value * 180 / Math.PI) % 360 : value
  if (!applySelectedProperties({ [property]: raw }, '调整模块安装位姿')) event.target.value = oldValue
}

function editSelectedLength() {
  panel.value = 'properties'
  nextTick(() => {
    const field = panelRef.value?.querySelector('[data-track-param="length"]')
    field?.scrollIntoView({ block: 'center' })
    field?.focus({ preventScroll: true })
    field?.select()
  })
}

// 悬停预览和画布尺寸变化都会重绘面板，输入中保留原始字符串，到提交才更新地图。
function trackParamValue(key) {
  if (trackParamDraft.value?.key === key) return trackParamDraft.value.value
  if (key === 'length' && pendingLengthEdit.value) return pendingLengthEdit.value.length
  return displayMm(selectedParams.value[key])
}

function cancelTrackParam(key, event) {
  trackParamDraft.value = null
  pendingLengthEdit.value = null
  event.target.value = displayMm(selectedParams.value[key])
  event.target.blur()
  showNotice('已取消参数修改，原连接保持。')
}

function onParamChange(key, event) {
  const instance = selectedModule.value
  const def = selectedDef.value
  if (!instance || !def?.params?.[key]) return
  const oldValue = resolveParams(def, instance.params)[key]
  const requestedValue = event.target.value
  if (requestedValue === displayMm(oldValue)) {
    pendingLengthEdit.value = null
    return showNotice('参数未变化，原连接保持。')
  }
  const result = updateInstanceParamsWithLinkage(lineItems.value, instance.id, { [key]: requestedValue }, { keepConnectedEnd: true })
  if (!result.ok) {
    event.target.value = displayMm(oldValue)
    const hasTwoConnectedEnds = def.id === 'straight'
      && key === 'length'
      && selectedPorts.value.filter((entry) => ['in', 'out'].includes(entry.portId) && entry.peer).length === 2
    pendingLengthEdit.value = result.code === 'linkage-conflict' && hasTwoConnectedEnds
      ? { instanceId: instance.id, length: Number(requestedValue) }
      : null
    if (pendingLengthEdit.value) {
      event.target.value = requestedValue
      showNotice('请选择固定端，确认后再改变轨长。')
      nextTick(() => panelRef.value?.querySelector('[data-open-loop-edit]')?.scrollIntoView({ block:'nearest' }))
    } else showError(result.message)
    return
  }
  pendingLengthEdit.value = null
  autoCandidates.value = []
  autoPickKeys.value = []
  pending.value = null
  if (result.code === 'unchanged') {
    event.target.value = displayMm(oldValue)
    return showNotice(result.message)
  }
  if (!commit(result.instances, '调整模块参数')) return
  event.target.value = displayMm(result.params[key])
  showNotice(result.message)
}

function applyLengthAndOpenPort(anchorPortId) {
  const pendingEdit = pendingLengthEdit.value
  if (!pendingEdit || pendingEdit.instanceId !== selectedModule.value?.id) return
  const result = updateStraightLengthWithOpenPort(lineItems.value, pendingEdit.instanceId, pendingEdit.length, anchorPortId)
  if (!result.ok) {
    showError(result.message)
    return
  }
  pendingLengthEdit.value = null
  autoCandidates.value = []
  autoPickKeys.value = []
  pending.value = null
  if (!commit(result.instances, '闭环改长并打开端口')) return
  showNotice(result.message)
}

function cleanSelectedEmptyTaps(event) {
  const instance = selectedModule.value
  if (!instance || selectedDef.value?.id !== 'straight') return
  const taps = normalizeTaps(instance)
  const kept = taps.filter((tap) => portIndex.value.links.has(`${instance.id}:${tap.portId}`))
  const removed = taps.length - kept.length
  if (!removed) {
    showNotice('当前直轨没有可清理的空 T 接驳口；仍连接支线的 T 口会保留。')
    return
  }
  const replacement = { ...instance }
  if (kept.length) replacement.taps = kept
  else delete replacement.taps
  pending.value = null
  commit(
    lineItems.value.map((item) => (item.id === instance.id ? replacement : item)),
    '清理空 T 接驳口'
  )
  showNotice(`已清理「${instance.name || instance.id}」的 ${removed} 个未连接支线的空 T 接驳口；仍连接支线的 T 口和轨道保留。`)
  releasePointerFocus(event)
}

function fitSelectedToGap() {
  const instance = selectedModule.value
  if (!instance) return
  const result = fitStraightToGap(lineItems.value, instance.id)
  if (result.status !== 'fitted') {
    showError(result.message)
    return
  }
  autoCandidates.value = []
  autoPickKeys.value = []
  pending.value = null
  if (!commit(result.instances, '同轴精确补齐')) return
  showNotice(result.message)
}

function deleteSelected() {
  if (panState || wireState.value || resizeState.value || tapDragState.value || attachmentDrag.value) return showNotice('请先结束拖动。')
  if (pending.value) return showNotice('按 Esc 退出待放件，再选中要删除的对象。')
  if (multiSelected.value) {
    const items = selectedItems.value
    const impact = removalImpact(items, portIndex.value, editSigns.value, motion.value)
    const detail = impact.length ? '涉及' + impact.join('、') + '。' : ''
    if (!window.confirm('删除本线选中的 ' + items.length + ' 段轨道（' + selectedIds.value.join('、') + '）？' + detail + '可一次撤销。')) return
    const next = lineItems.value.filter(item => !selectedIds.value.includes(item.id))
    if (!commit(next, '批量删除轨道')) return
    selectedId.value = null
    hoverPortKey.value = null
    resetAutoTools()
    showNotice('已删除 ' + items.length + ' 段轨道，可用 Ctrl+Z 一次撤销。')
    return
  }
  const id = selectedId.value
  if (!id) return showNotice('请先选中要删除的轨道或附件。')
  const instance = lineItems.value.find((item) => item.id === id)
  if (!instance) return
  if (selectedAttachmentKey.value) {
    const a = selectedAttachment.value
    if (!a) { selectedAttachmentKey.value = null; return showNotice('附件选择已失效，请重新选择。') }
    const markers = { ...instance.markers, [a.kind]:instance.markers[a.kind].filter(m=>m.id!==a.marker.id) }
    const key = markerKey(instance,a.kind,a.marker)
    if (editSigns.value.boards.some(b=>b.target===key) && !window.confirm('同时移除该附件的信息牌？')) return
    const next = lineItems.value.map(item=>item.id===id?{...item,markers}:item)
    if (commit(next,'删除'+a.kindLabel)) {
      selectedAttachmentKey.value = selectedId.value = null
      showNotice('已删除' + a.kindLabel + '「' + a.marker.id + '」，保留承载轨道。可撤销。')
    }
    return
  }
  const impact = removalImpact([instance], null, editSigns.value, motion.value)
  if (impact.length && !window.confirm('删除轨道 '+id+' 将一并移除'+impact.join('、')+'。确认删除？')) return
  const next = lineItems.value.filter((item) => item.id !== id)
  pending.value = null
  if (!commit(next, '删除模块')) return
  selectedId.value = null
  hoverPortKey.value = null
  autoCandidates.value = []
  autoPickKeys.value = []
  let hint = ''
  const autoScan = findAutoClosures(next)
  const emptyTapCount = buildPortIndex(next).free.filter((entry) => entry.port?.tap).length
  if (autoScan.status === 'ready') hint = ` 检测到可自动闭合的缺口 ${autoScan.candidates[0].fromLabel} ↔ ${autoScan.candidates[0].toLabel}，点上方「一键闭合」即可自动适配。`
  else if (autoScan.status === 'ambiguous') hint = ` 检测到 ${autoScan.candidates.length} 个可闭合目标，点上方「一键闭合」查看并选择。`
  else if (autoScan.freeCount >= 2) hint = ' 当前没有可直接自动补段的端口对，可点「点选两个端口」检查具体原因。'
  if (emptyTapCount) hint += ` 留有 ${emptyTapCount} 个空闲 T 接驳口：可用「T 形支线」工具继续连接，或选中所属直轨清理空 T。`
  showNotice(`已删除选中模块「${instance.name || getModule(instance.moduleId, instance.plateId)?.name || id}」。${hint}`)
}

// ---------- 地图文件 ----------

function backupDesign() {
  try {
    downloadDesign({ name: '临时地图', ...current.value, document: designSnapshot() }, true)
    showNotice('已导出完整方案草稿。')
  } catch (err) { showError(err.message) }
}

function currentMapText() {
  return JSON.stringify(serializeMap(props.modelValue, { signs: editSigns.value, lines: editLines.value, vehicleLinks: editVehicleLinks.value }), null, 2)
}
function loadCurrentIntoText() {
  if (ioChanged.value && !window.confirm('读取当前地图会覆盖尚未导入的文本，继续吗？')) return
  try {
    ioText.value = ioBaseline.value = currentMapText()
    ioError.value = ''
  } catch (err) { ioError.value = err.message }
}
function toggleIo() {
  ioOpen.value = !ioOpen.value
  if (ioOpen.value && !ioChanged.value) loadCurrentIntoText()
}

function openCad() {
  cadOpen.value = true
}

function applyCad(map, preview = false) {
  if (!importMap(null, map, '导入 CAD 轨道图')) return
  cadOpen.value = false
  ioOpen.value = false
  if (preview) nextTick(() => emit('cad-preview'))
  savedActiveName.value = ''
  saveNameInput.value = ''
}

function importMap(event, data = ioText.value, label = '导入地图 JSON') {
  const { instances, signs, lines, vehicleLinks, error } = parseMap(data)
  if (error) {
    ioError.value = error
    return
  }
  if (!loadDocument(instances, label, signs || emptySigns(), lines, vehicleLinks)) return
  if (event) ioBaseline.value = ioText.value
  selectedId.value = null
  hoverPortKey.value = null
  ioError.value = ''
  resetAutoTools()
  nextTick(() => fitView())
  const imported = findAutoClosures(instances.filter(inLine))
  const closable = imported.status === 'ready'
    ? '；检测到 1 个可一键闭合的缺口'
    : imported.status === 'ambiguous'
      ? `；检测到 ${imported.candidates.length} 个可闭合目标，可一键查看并选择`
      : ''
  showNotice(`已导入 ${instances.length} 件模块${closable}`)
  // 导入成功后把焦点还给画布快捷键情境；否则真实点击留下的按钮焦点会
  // 按原生控件保护规则拦住空图待放件的 R 旋转。键盘触发的导入不强制移焦。
  releasePointerFocus(event)
  return true
}

async function copyMap() {
  try {
    if (!navigator.clipboard?.writeText) throw Error('剪贴板不可用')
    await navigator.clipboard.writeText(ioText.value)
    showNotice('已复制输入框内容。')
  } catch {
    ioInput.value?.select()
    showError('无法访问剪贴板，已选中文本，请手动复制。')
  }
}

function downloadMap() {
  let text
  try { text = currentMapText() }
  catch (err) { showError(err.message); return }
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'rcv-track-map.json'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  showNotice('已导出 rcv-track-map.json')
}

function loadMotionExample() {
  const { instances, lines } = motionExample()
  for (const line of lines) line.liveDelay = 2
  if (!loadDocument(instances, '加载 RFID 定位示例', emptySigns(), lines)) return
  motion.value = { ...motion.value, delay: 2, bindings: {} }
  ioOpen.value = false
  nextTick(fitView)
  showNotice('已装入 11 张定位卡。打开手动调试，依次点卡即可查看 2 秒延时动画。可撤销。')
}
function loadLineExample() {
  const { instances, lines } = createLineExample()
  if (!loadDocument(instances, '加载双线示例', emptySigns(), lines)) return
  ioOpen.value = false
  nextTick(fitView)
  showNotice('已加载主线和装配线。左上角可切换线路，试运行会同时启动两辆车。可撤销。')
}

function restoreDefault() {
  const next = createDefaultMap()
  if (!loadDocument(next, '加载示例闭环', emptySigns())) return
  selectedId.value = null
  hoverPortKey.value = null
  ioOpen.value = false
  ioError.value = ''
  resetAutoTools()
  nextTick(() => fitView())
  showNotice('已加载示例闭环（19 件模块）；可用 Ctrl+Z 返回加载前的编辑图。')
}

/** 用户主动从空白地图开始；保留撤销能力，不自动恢复默认成品。 */
function createBlankMap() {
  if (!loadDocument([], '新建空白地图', emptySigns())) return
  selectedId.value = null
  hoverPortKey.value = null
  ioOpen.value = false
  ioError.value = ''
  resetAutoTools()
  nextTick(() => {
    if (!lineItems.value.length && props.active && !pending.value) {
      fitView()
      armPending(undefined, true)
    }
  })
  showNotice('已新建空白地图：请选择模块后放置第一件轨道。可用 Ctrl+Z 撤销。')
}

// ---------- 用户主动保存与恢复（localStorage 命名存档） ----------

function getLocalStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function formatSavedAt(value) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '时间未知'
  const pad = (number) => String(number).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function refreshSavedMaps() {
  const result = readSavedMaps(getLocalStorage())
  savedMaps.value = result.entries
  savedMapsError.value = result.error || ''
  if (savedActiveName.value && !result.entries.some((entry) => entry.name === savedActiveName.value)) {
    savedActiveName.value = ''
  }
  if (pendingOverwriteName.value && !result.entries.some((entry) => entry.name === pendingOverwriteName.value)) {
    pendingOverwriteName.value = ''
  }
  if (pendingDeleteName.value && !result.entries.some((entry) => entry.name === pendingDeleteName.value)) {
    pendingDeleteName.value = ''
  }
}

function saveCurrentMap(event, confirmedOverwrite = false) {
  const normalized = normalizeSavedMapName(saveNameInput.value)
  if (!confirmedOverwrite && normalized && savedMaps.value.some((entry) => entry.name === normalized)) {
    pendingOverwriteName.value = normalized
    pendingDeleteName.value = ''
    showNotice(`本地存档「${normalized}」已存在；请确认覆盖，或取消保留原存档与当前地图。`)
    releasePointerFocus(event)
    return
  }
  pendingOverwriteName.value = ''
  pendingDeleteName.value = ''
  const result = saveNamedMap(getLocalStorage(), saveNameInput.value, props.modelValue, undefined, editSigns.value, editLines.value, editVehicleLinks.value)
  if (!result.ok) {
    savedMapsError.value = result.error || '本地保存失败；当前地图未受影响。'
    showError(savedMapsError.value)
    releasePointerFocus(event)
    return
  }
  savedMaps.value = result.entries
  savedMapsError.value = result.warning || ''
  savedActiveName.value = result.entry.name
  saveNameInput.value = result.entry.name
  showNotice(`已保存本地存档「${result.entry.name}」：${result.entry.moduleCount} 件模块；仅保存当前编辑地图，不包含预览。${result.warning ? '已跳过并原样保留其它不可用条目。' : ''}`)
  releasePointerFocus(event)
}

function confirmOverwriteMap(event) {
  const name = pendingOverwriteName.value
  if (!name) return
  pendingOverwriteName.value = ''
  pendingDeleteName.value = ''
  saveCurrentMap(event, true)
}

function cancelOverwriteMap(event) {
  const name = pendingOverwriteName.value
  pendingOverwriteName.value = ''
  pendingDeleteName.value = ''
  showNotice(name ? `已取消覆盖本地存档「${name}」；原存档与当前编辑图均未改变。` : '已取消覆盖；原存档与当前编辑图均未改变。')
  releasePointerFocus(event)
}

function restoreSavedMap(name, event) {
  const entry = savedMaps.value.find((item) => item.name === name)
  if (!entry) {
    showError('未找到该本地存档，可能已被删除；当前地图未受影响。')
    releasePointerFocus(event)
    return
  }
  const restored = savedMapToInstances(entry)
  if (restored.error || !Array.isArray(restored.instances)) {
    showError(`恢复存档「${name}」失败：${restored.error || '地图数据无效'}；当前地图未受影响。`)
    releasePointerFocus(event)
    return
  }
  if (!loadDocument(restored.instances, `恢复本地存档「${entry.name}」`, restored.signs || emptySigns(), restored.lines, restored.vehicleLinks)) return
  pendingOverwriteName.value = ''
  pendingDeleteName.value = ''
  resetAutoTools()
  ioError.value = ''
  selectedId.value = null
  hoverPortKey.value = null
  saveNameInput.value = entry.name
  savedActiveName.value = entry.name
  savedMapsError.value = readSavedMaps(getLocalStorage()).error || ''
  nextTick(() => fitView())
  showNotice(`已恢复本地存档「${entry.name}」（${restored.instances.length} 件模块）；可用 Ctrl+Z 撤销恢复。`)
  releasePointerFocus(event)
}

function requestRemoveSavedMap(name, event) {
  if (!savedMaps.value.some((entry) => entry.name === name)) {
    showError('未找到该本地存档，可能已被删除；当前地图未受影响。')
    releasePointerFocus(event)
    return
  }
  pendingOverwriteName.value = ''
  pendingDeleteName.value = name
  showNotice(`请确认是否删除本地存档「${name}」；确认前原存档保持不变。`)
  releasePointerFocus(event)
}

function cancelRemoveSavedMap(event) {
  const name = pendingDeleteName.value
  pendingDeleteName.value = ''
  pendingOverwriteName.value = ''
  showNotice(name ? `已取消删除本地存档「${name}」；原存档保持不变。` : '已取消删除本地存档；原存档保持不变。')
  releasePointerFocus(event)
}

function confirmRemoveSavedMap(name, event) {
  if (pendingDeleteName.value !== name) return
  pendingDeleteName.value = ''
  removeSavedMap(name, event)
}

function removeSavedMap(name, event) {
  pendingDeleteName.value = ''
  pendingOverwriteName.value = ''
  const result = deleteSavedMap(getLocalStorage(), name)
  if (!result.ok) {
    savedMapsError.value = result.error || '删除本地存档失败；存档与当前地图未受影响。'
    showError(savedMapsError.value)
    releasePointerFocus(event)
    return
  }
  savedMaps.value = result.entries
  savedMapsError.value = result.warning || ''
  if (savedActiveName.value === name) savedActiveName.value = ''
  showNotice(result.removed ? `已删除本地存档「${name}」；当前编辑地图未改变。${result.warning ? '其它不可用条目已原样保留。' : ''}` : `本地存档「${name}」已不存在。`)
  releasePointerFocus(event)
}

watch(saveNameInput, (value) => {
  // 输入框改成了另一个名称（规范化后）即撤销尚未确认的覆盖提示。
  if (pendingOverwriteName.value && normalizeSavedMapName(value) !== pendingOverwriteName.value) {
    pendingOverwriteName.value = ''
  }
})

// ---------- 二维俯视画布 ----------

const worldTransform = computed(() => `translate(${panX.value} ${panY.value}) scale(${scale.value})`)
// 轨身按屏幕像素绘制，点击范围保留原轨道外宽，缩小看全图时也容易选中。
const railStyle = computed(() => ({
  '--rail-width': Math.min(12, 2 + 42 * scale.value) + 'px',
  '--rail-hit': Math.max(12, 134 * scale.value) + 'px',
}))
const zoomPercent = computed(() => Math.round(scale.value * 100))

function worldToScreen(x, z) {
  return { x: x * scale.value + panX.value, y: z * scale.value + panY.value }
}

function fitView() {
  const w = size.w
  const h = size.h
  if (!props.modelValue.length) {
    scale.value = Math.min(w, h) / 6000
    panX.value = w / 2
    panY.value = h / 2
    hasFit = true
    return
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const add = (point) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return
    minX = Math.min(minX, point.x)
    maxX = Math.max(maxX, point.x)
    minY = Math.min(minY, point.z)
    maxY = Math.max(maxY, point.z)
  }
  for (const instance of props.modelValue) {
    for (const path of worldPaths(instance, { physical: true })) {
      path.points.forEach(add)
      for (const jump of path.jumps || []) {
        add(jump.from)
        add(jump.to)
      }
    }
    for (const port of worldPorts(instance)) add(port.world)
  }
  const bw = Math.max(1, maxX - minX)
  const bh = Math.max(1, maxY - minY)
  const pad = Math.min(130, Math.max(64, Math.min(w, h) * 0.13))
  // 顶边还需留出画布工具条和轨道外侧的附件标识。
  const top = Math.max(pad, w >= 720 ? 96 : 132)
  scale.value = Math.max(MIN_SCALE, Math.min(MAX_SCALE, (w - pad * 2) / bw, (h - top - pad) / bh))
  panX.value = (w - bw * scale.value) / 2 - minX * scale.value
  panY.value = (h + top - pad - bh * scale.value) / 2 - minY * scale.value
  hasFit = true
}

function zoomBy(factor, cx = size.w / 2, cy = size.h / 2) {
  const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale.value * factor))
  if (next === scale.value) return
  const wx = (cx - panX.value) / scale.value
  const wy = (cy - panY.value) / scale.value
  scale.value = next
  panX.value = cx - wx * next
  panY.value = cy - wy * next
}

function onWheel(event) {
  const rect = svgRef.value?.getBoundingClientRect()
  if (!rect) return
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  zoomBy(Math.exp(-event.deltaY * 0.0015), x, y)
}

function onCanvasPointerDown(event, insertId = null) {
  if (event.button !== 0 || panState || event.isPrimary === false || attachmentDrag.value ||
      wireState.value || resizeState.value || tapDragState.value) return
  const moduleElement = event.target?.closest?.('[data-module-id]')
  panState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    panX: panX.value,
    panY: panY.value,
    moved: false,
    insertId,
    moduleId: moduleElement?.getAttribute('data-module-id') || null
  }
  try {
    svgRef.value?.setPointerCapture(event.pointerId)
  } catch {
    // 某些合成事件没有可捕获指针；拖动画布仍可通过普通 pointermove 完成。
  }
}

function onCanvasPointerMove(event) {
  if (attachmentDrag.value) {
    moveAttachmentDrag(event)
    return
  }
  if (tapDragState.value) {
    moveTapDrag(event)
    return
  }
  if (wireState.value) {
    moveWire(event)
    return
  }
  if (resizeState.value) {
    moveResize(event)
    return
  }
  if (panState && event.pointerId === panState.pointerId) {
    const dx = event.clientX - panState.startX
    const dy = event.clientY - panState.startY
    if (!panState.moved && Math.hypot(dx, dy) > 4) panState.moved = true
    if (!panState.moved) return
    insertionHover.value = null
    isPanning.value = true
    panX.value = panState.panX + dx
    panY.value = panState.panY + dy
    return
  }
  if (pending.value) {
    insertionHover.value = null
    // 未按下的鼠标移动即可定位待放件；它只是临时预览，不触发任何地图/历史写入。
    const pointer = pointerWorldFromEvent(event)
    pending.value.x = pointer.x
    pending.value.z = pointer.z
    return
  }
  updateTranslationInsertionHover(event)
}

function updateTranslationInsertionHover(event) {
  if (!insertionActive.value || event.ctrlKey || event.metaKey || event.shiftKey) {
    insertionHover.value = null
    return
  }
  const element = event.target?.closest?.('[data-module-id]')
  const instanceId = element?.getAttribute('data-module-id') || ''
  const instance = lineItems.value.find((item) => item.id === instanceId)
  if (instance?.moduleId !== 'straight') {
    insertionHover.value = null
    return
  }
  insertionHover.value = { instanceId, point: pointerWorldFromEvent(event) }
}

function clearTranslationInsertionHover() {
  insertionHover.value = null
}

function finishPan(event, cancelled) {
  if (!panState || event.pointerId !== panState.pointerId) return
  const state = panState
  panState = null
  isPanning.value = false
  try {
    svgRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    // 指针捕获可能已由浏览器释放。
  }
  if (state.insertId) insertionHover.value = null
  if (cancelled || state.moved || Math.hypot(event.clientX - state.startX, event.clientY - state.startY) > 4) return
  const rect = svgRef.value.getBoundingClientRect()
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return
  if (state.insertId) {
    const releasedOn = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-module-id]')
    if (releasedOn?.getAttribute('data-module-id') === state.insertId) insertAt(state.insertId, event)
    return
  }
  if (pending.value) {
    // 触摸操作没有悬停事件，落点以本次松手位置为准。
    Object.assign(pending.value, pointerWorldFromEvent(event))
    placePending()
    return
  }
  if (state.moduleId) selectModule(state.moduleId)
  else selectedId.value = selectedAttachmentKey.value = null
}

function onCanvasPointerUp(event) {
  if (attachmentDrag.value) {
    finishAttachmentDrag(event, false)
    return
  }
  if (tapDragState.value) {
    finishTapDrag(event, false)
    return
  }
  if (wireState.value) {
    finishWire(event, false)
    return
  }
  if (resizeState.value) {
    finishResize(event, false)
    return
  }
  finishPan(event, false)
}

function onCanvasPointerCancel(event) {
  if (attachmentDrag.value) {
    finishAttachmentDrag(event, true)
    return
  }
  if (tapDragState.value) {
    finishTapDrag(event, true)
    return
  }
  if (wireState.value) {
    finishWire(event, true)
    return
  }
  if (resizeState.value) {
    finishResize(event, true)
    return
  }
  finishPan(event, true)
}

function pointsAttr(points) {
  return points.map((point) => `${Number(point.x.toFixed(2))},${Number(point.z.toFixed(2))}`).join(' ')
}

function solidSegments(path) {
  const jumps = new Map((path.jumps || []).map((jump) => [jump.index, jump]))
  const segments = []
  let current = []
  path.points.forEach((point, index) => {
    if (index > 0 && jumps.has(index - 1)) {
      if (current.length > 1) segments.push(current)
      current = [point]
    } else {
      current.push(point)
    }
  })
  if (current.length > 1) segments.push(current)
  return segments
}

const trackLayers = computed(() => lineItems.value.map((instance) => {
  const def = getModule(instance.moduleId, instance.plateId)
  const dual = def?.id === 'dual-transfer' ? resolveParams(def, instance.params) : null
  return {
    instance,
    def,
    pitch: dual?.pitch, half: dual && dual.length / 2,
    paths: worldPaths(instance, { physical: true }).map((path) => ({ ...path, segments: solidSegments(path) }))
  }
}))

// 端头、双轨切轨的另一停靠位没有实体轨。虚线只标识位置，不参与拾取或连接。
function transferGuide(instance) {
  if (!['end-transfer', 'dual-transfer'].includes(instance.moduleId)) return ''
  const { pitch, length } = resolveParams(getModule(instance.moduleId), instance.params)
  const x = instance.moduleId === 'end-transfer' ? pitch / 2 : pitch
  return 'M ' + (x - pitch) + ' 0 H ' + x + ' M ' + x + ' ' + (-length / 2) + ' v ' + length
}

function machineShape(instance) {
  const def = getModule(instance.moduleId, instance.plateId)
  if (!def) return null
  const params = resolveParams(def, instance.params)
  if (def.kind === 'rotation' && instance.moduleId !== 'rot90_single') {
    const left = def.hand === 'left'
    return { type: 'switch', cx: left ? -165 : 165, cy: left ? -155 : 155, r: 535 }
  }
  if (instance.moduleId === 'rot90_single') return { type: 'rot90', r: params.length / 2 + 120 }
  if (instance.moduleId === 'dual-transfer') {
    const width = params.pitch * 2 + 220
    const height = params.length + 150
    return { type: 'dualTransfer', x: -width / 2, y: -height / 2, width, height, rx: 48 }
  }
  if (instance.moduleId === 'translation') {
    const width = params.pitch + 280
    const height = params.length + 210
    return { type: 'translation', x: -width / 2, y: -height / 2, width, height, rx: 52 }
  }
  if (def.kind === 'lift') {
    const width = 300
    const height = params.length + 180
    return { type: 'lift', x: -width / 2, y: -height / 2, width, height, rx: 80 }
  }
  if (def.kind === 'endTransfer') {
    const width = params.pitch + 280
    const height = params.length + 210
    return { type: 'endTransfer', x: -width / 2, y: -height / 2, width, height, rx: 64 }
  }
  return null
}

const machineLayers = computed(() => lineItems.value
  .map((instance) => ({ instance, shape: machineShape(instance) }))
  .filter((layer) => !!layer.shape))

function machineTransform(instance) {
  const degrees = -((instance.rot || 0) * 180 / Math.PI)
  return `translate(${instance.x} ${instance.z}) rotate(${degrees})`
}

function liftMarkDegrees(instance) {
  return ((instance.rot || 0) * 180) / Math.PI
}

const freePorts = computed(() => {
  const tapTargetKey = tapDragState.value?.moved && tapDragState.value.target?.raw?.type === 'port'
    ? tapDragState.value.target.raw.key
    : null
  return portIndex.value.free.map((entry) => {
  const screen = worldToScreen(entry.world.x, entry.world.z)
  const dirX = entry.dir.dirX
  const dirZ = entry.dir.dirZ
  const tipX = dirX * 25
  const tipY = dirZ * 25
  const baseX = dirX * 18
  const baseY = dirZ * 18
  const perpX = -dirZ * 4.5
  const perpY = dirX * 4.5
  return {
    ...entry,
    sx: screen.x,
    sy: screen.y,
    dirX,
    dirZ,
    arrowHead: `${tipX},${tipY} ${baseX + perpX},${baseY + perpY} ${baseX - perpX},${baseY - perpY}`,
    tap: !!entry.port?.tap,
    picked: autoPickMode.value && autoPickKeys.value.includes(entry.key),
    hovered: hoverPortKey.value === entry.key,
    previewTarget: (isPlacementContext.value && hoverPortKey.value === entry.key) || tapTargetKey === entry.key
  }
})
})

function onResize() {
  if (!props.active) return
  const rect = stageRef.value?.getBoundingClientRect()
  if (!rect) return
  const nextW = Math.max(1, Math.round(rect.width))
  const nextH = Math.max(1, Math.round(rect.height))
  if (nextW === size.w && nextH === size.h) return
  const oldW = size.w
  const oldH = size.h
  size.w = nextW
  size.h = nextH
  if (!hasFit) {
    fitView()
  } else {
    panX.value += (nextW - oldW) / 2
    panY.value += (nextH - oldH) / 2
  }
}

watch(selectedId, () => {
  trackParamDraft.value = null
  pendingLengthEdit.value = null
  referenceId.value = ''
  if (selectedAttachmentKey.value && !selectedAttachment.value) selectedAttachmentKey.value = null
  if (panelRef.value) panelRef.value.scrollTop = 0
})
watch(() => lineItems.value.length, (length) => {
  if (!props.active) return
  if (length === 0) {
    // 空图起点：下一帧居中并在没有待放件时准备第一件；用户拖拽期间不抢状态。
    if (!tapToolActive.value && !tapDragState.value && !pending.value && !autoPickMode.value && !wireState.value && !resizeState.value) {
      nextTick(() => {
        if (!lineItems.value.length && !tapToolActive.value && !tapDragState.value && !pending.value && !autoPickMode.value && !wireState.value && !resizeState.value) {
          fitView()
          armPending(undefined, true)
        }
      })
    }
  } else if (pending.value?.auto) {
    // 由自动首件准备的待放件只服务于空图；导入/恢复/撤销使图非空后立即清除幽灵。
    pending.value = null
  }
})

let surveyFitPending = false
watch(() => props.active, (isActive) => {
  if (!isActive) {
    focusMode.value = false
    installation.value = null
    // 切到其它模式：取消进行中的拖线、调长或 T 支线拖拽并释放捕获/预览；地图历史、选中的直轨与待放件保持。
    if (tapDragState.value) cancelTapDrag(false)
    if (wireState.value) cancelWire(false)
    if (resizeState.value) cancelResize(false)
    hoverPortKey.value = null
    cancelPointerEdits()
    clearPortClickGuard()
    resetAutoTools()
    return
  }
  nextTick(() => {
    if (!props.active) return
    const firstVisit = !hasFit
    onResize()
    if (!hasFit || surveyFitPending) fitView()
    surveyFitPending = false
    if (firstVisit && !lineItems.value.length && !pending.value && !tapToolActive.value) armPending(undefined, true)
    // 从方案配置切回时让快捷键回到画布，不拦截用户在侧栏内的键盘导航。
    if (document.activeElement?.matches('.sidebar [data-page="mapeditor"]')) svgRef.value?.focus({ preventScroll: true })
  })
})

onMounted(() => {
  refreshSavedMaps()
  window.addEventListener('keydown', onWindowKeydown, true)
  window.addEventListener('pointerup', releasePortClickGuardAfterPointerUp, true)
  resizeObserver = new ResizeObserver(onResize)
  if (stageRef.value) resizeObserver.observe(stageRef.value)
  nextTick(() => {
    if (!props.active) return
    // 首次从运行态切入编辑时 ResizeObserver 可能早于 active 生效而跳过；这里显式量取舞台，
    // 避免沿用 960×600 初始尺寸导致 SVG 视框与叠加端口坐标发生缩放/偏移。
    onResize()
    fitView()
    if (!lineItems.value.length && !pending.value && !tapToolActive.value) armPending(undefined, true)
  })
})

onBeforeUnmount(() => {
  emit('canvas-state', {})
  window.removeEventListener('keydown', onWindowKeydown, true)
  window.removeEventListener('pointerup', releasePortClickGuardAfterPointerUp, true)
  if (clickGuardTimer) clearTimeout(clickGuardTimer)
  clickGuardTimer = null
  resizeObserver?.disconnect()
  resizeObserver = null
  cancelPointerEdits()
  clearPortClickGuard()
  cancelTapDrag(false)
  clearPortClickGuard()
  wireState.value = null
  resizeState.value = null
  pending.value = null
  tapDragState.value = null
  hoverPortKey.value = null
  autoPickMode.value = false
  autoPickKeys.value = []
  autoCandidates.value = []
})

// 复用编辑器的单步撤销与原线路绑定保留逻辑。切回地图、画布可见后再取景。
function appendSurvey(plan) {
  const { items, lines, lineId, added } = plan
  if (!added.length || !commitDocument(items, '加入巡线轨道', editSigns.value, lines, lineId)) return false
  ioOpen.value = false
  panel.value = ''
  surveyFitPending = true
  showNotice('已加入 ' + added.length + ' 段巡线轨道。可撤销，保存方案后生效。')
  return true
}
// 预铺底图读卡绑定：只提交已校验的新增 RFID 点位，轨道几何、连接与线路配置保持不变，整步可撤销。
function applySurveyBindings(plan) {
  if (!commitDocument(plan.items, '底图读卡绑定', editSigns.value, editLines.value, activeLineId.value)) return false
  showNotice('已写入 ' + plan.added + ' 个 RFID 点位，沿用 ' + plan.reused + ' 个原有位置。可撤销，保存方案后生效。')
  return true
}
defineExpose({ appendSurvey, applySurveyBindings, applyProperties, applyMotionSettings, showError, showNotice, editRfid, applyBodyMarks, saveVehicles, saveVehicleLinks, undo, redo, notice, recordPayloadChange })
</script>

<style scoped>
.me-editor-root {
  display:grid; grid-template-columns:0 minmax(0,1fr) 0; grid-template-rows:auto minmax(0,1fr) auto;
  grid-template-areas:'bar bar bar' 'tools canvas properties' 'foot foot foot';
  min-width:0; min-height:0; flex:1 1 0; background: var(--bg-card);
}
.me-editor-root[data-panel=tools] {grid-template-columns:232px minmax(0,1fr) 0}
.me-editor-root[data-panel=files] {grid-template-columns:316px minmax(0,1fr) 0}
.me-editor-root:is([data-panel=properties],[data-panel=keys]) {grid-template-columns:0 minmax(0,1fr) 300px}
.me-editor-root .me-panel,.me-editor-root .me-properties-panel {padding:8px; scrollbar-width:thin}
.me-editor-root .me-stage {border-radius:0}
.workbar,.edit-foot,.edit-commands { display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0 }
.workbar,.edit-foot {font-size:12px;color:var(--text-2);padding:6px 12px}
.workbar {grid-area:bar;border-bottom:1px solid var(--line)}
.workbar [aria-pressed=true] {background:var(--accent-soft);color:var(--accent-text);border-color:var(--accent)}
.bar-space {flex:1}
.edit-foot {grid-area:foot;border-top:1px solid var(--line);min-height:52px;gap:10px}
.readout {display:grid;gap:2px;flex:1 1 230px;min-width:0;overflow-wrap:anywhere;color:var(--muted)}
.readout strong {color:var(--text);font-size:13px}
.readout.error {color:var(--warn-text)}
.readout span {max-height:3.1em;overflow:auto;line-height:1.5}
.workbar select,.edit-commands select {background:var(--bg-card);color:var(--text);font:inherit;border:1px solid var(--line);border-radius:7px;padding:6px;max-width:min(100%,200px)}
.align-preview {position:absolute;inset:0;width:100%;height:100%;pointer-events:none;fill:none;stroke:var(--accent)}
.align-preview :is(line,polyline,circle) {vector-effect:non-scaling-stroke;stroke-width:3px;stroke-dasharray:7 5}
.align-preview .guide {stroke-width:1.2px;stroke-dasharray:4 4}
.align-preview circle {fill:var(--bg-card);stroke-dasharray:none}
.me-track-group.reference .me-rail-body {stroke:var(--accent);stroke-dasharray:18 6;stroke-linecap:butt}
.me-panel .me-card:has(textarea) {order:0}
.me-panel[data-editor-tools]>.me-card:first-child {order:0}
.me-editor-root .me-canvas-status {max-width:calc(100% - 24px);pointer-events:none}
.me-editor-root .me-canvas-status.roomy {top:12px;max-width:calc(100% - 414px)}
.me-editor-root .me-placement-tip {width:max-content;max-width:min(620px,calc(100% - 32px));pointer-events:none}
.me-editor-root[data-panel=files] .me-save-card {order:2}

.me-panel {
  grid-area: tools;
  width: auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-x: hidden;
  overflow-y: auto;
  padding-right: 4px;
  box-sizing: border-box;
}
.me-panel > .me-card { order: 1; }
.me-panel > .me-library-card { order: 0; }
.me-properties-panel {
  grid-area: properties;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  min-width: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding-right: 4px;
  box-sizing: border-box;
}
.me-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  font-size: 12px;
  flex: 0 0 auto;
}
.me-auto-card {
  border-color: var(--accent-border);
  background: linear-gradient(145deg, var(--accent-soft), var(--bg-subtle));
}
.me-properties-card {
  border-color: var(--accent-border);
}
.me-compose-card, .me-ids {
  padding-top: 8px;
  border-top: 1px solid var(--line);
}
.me-compose-card summary,.me-ids summary {cursor:pointer;color:var(--accent-text);font-weight:600}
.me-compose-card[open] > * + *,.me-ids[open] > * + * {margin-top:8px}
.me-canvas-status.blocked .me-status-dot {background:var(--warn-text)}
.readout .trial-warning {color:var(--warn-text);font-weight:600}
.me-port-list {
  display: grid;
  gap: 5px;
}
.me-port-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.me-port-row > span {
  min-width: 0;
  display: grid;
  gap: 2px;
}
.me-port-row small {
  color: var(--muted);
  overflow-wrap: anywhere;
}
.me-port-row button {
  flex: 0 0 auto;
}
.me-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.me-card-title {
  font-weight: 650;
  color: var(--text-2);
  letter-spacing: 0.02em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me-chip {
  flex: 0 0 auto;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-elev);
  color: var(--muted);
  font-size: 10px;
  line-height: 1.35;
}
.me-chip.accent {
  color: var(--accent-text);
  border-color: var(--accent-border);
  background: var(--accent-soft);
}
.me-chip.ok {
  color: var(--ok-text);
  border-color: var(--ok-border);
  background: var(--ok-soft);
}
.me-hint {
  margin: 0;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.55;
}
.me-auto-pick {
  color: var(--accent-text);
}
.me-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.me-actions .danger {
  align-self: auto;
}
.me-auto-list {
  display: grid;
  gap: 6px;
}
.me-candidate {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.me-candidate:hover {
  border-color: var(--accent-border);
}
.me-candidate em {
  color: var(--muted);
  font-size: 10.5px;
  font-style: normal;
  line-height: 1.4;
}
.me-library {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 6px;
}
.me-library-item {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-width: 0;
  min-height: 34px;
  padding: 6px 5px;
  border-radius: 9px;
  border: 1px solid var(--input-border);
  background: var(--bg-elev);
  color: var(--text-2);
  font: inherit;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.me-library-item:disabled { opacity: .46; cursor: not-allowed; }
.me-library-item:enabled:hover {
  border-color: var(--accent-border);
  background: var(--bg-hover);
}
.me-library-item.active {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-text);
  box-shadow: inset 0 0 0 1px var(--accent-border);
}
.me-library-item:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
.me-lib-icon {
  display: inline-flex;
  width: 17px;
  height: 17px;
  flex: 0 0 17px;
}
.me-lib-icon svg {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.me-switch-name { white-space: nowrap; }
.me-library-label {
  flex: 1;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.45;
}
.me-library-item:has(.me-ab-badge) { gap: 2px; padding-inline: 3px; }
.me-library-item:has(.me-ab-badge) .me-lib-icon { flex-basis: 15px; }
.me-ab-badge {
  flex: 0 0 auto;
  padding: 1px 2px;
  border-radius: 4px;
  background: var(--bg-hover);
  color: var(--muted);
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: 0.01em;
}
.me-library-item.active .me-ab-badge {
  color: var(--accent-text);
  background: var(--bg-elev);
}
.me-lift-badge {
  flex: 0 0 auto;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(34, 211, 238, 0.16);
  color: var(--accent-text);
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: 0.02em;
}
.me-library-item.active .me-lift-badge {
  background: var(--bg-elev);
}
.me-lift-card {
  display: grid;
  gap: 8px;
  padding: 10px;
  border-radius: 10px;
  border: 1px solid var(--accent-border);
  background: var(--accent-soft);
}
.me-lift-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--accent-text);
  font-size: 11.5px;
  font-weight: 650;
}
.me-lift-card .me-hint {
  margin: 0;
  color: var(--text-2);
  font-size: 10.5px;
  line-height: 1.6;
}
kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 19px;
  padding: 0 5px;
  border-radius: 5px;
  border: 1px solid var(--line-strong);
  border-bottom-width: 2px;
  background: var(--bg-subtle);
  color: var(--text-2);
  font: 600 10px/1 var(--font-mono);
  box-sizing: border-box;
}
.me-length-mode {display:grid;grid-template-columns:1fr 1.1fr;gap:3px;padding:3px;border:1px solid var(--line);border-radius:8px;background:var(--bg-card)}
.me-length-mode button {font:inherit;font-size:12px;padding:7px 0;border:0;border-radius:5px;color:var(--text-2);background:transparent;cursor:pointer}
.me-length-mode button[aria-pressed=true] {background:var(--accent);color:white;font-weight:600}
.me-length-mode button:disabled {opacity:.5;cursor:default}
.me-anchor-choice {background:var(--accent-soft);border:1px solid var(--accent-border);color:var(--text)}
.me-anchor-choice .me-actions {flex-wrap:wrap}
.me-kv {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
  color: var(--muted);
  font-size: 11.5px;
}
.me-kv > span {
  flex: 0 0 auto;
  white-space: nowrap;
}
.me-kv b,
.me-kv code {
  min-width: 0;
  color: var(--text-2);
  font-weight: 550;
  text-align: right;
  overflow-wrap: break-word;
}
.me-kv code {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-elev);
  border: 1px solid var(--line);
  font: 10.5px/1.4 var(--font-mono);
}
.me-field {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 11.5px;
}
.me-field > span {
  flex: 0 0 70px;
}
.me-placement-settings {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 10px;
  margin-top: 2px;
  border-top: 1px solid var(--line);
}
.me-placement-settings .me-field > span {
  flex-basis: 52px;
}
@media (max-height: 820px) {
  .me-library-item { padding-block: 3px; line-height: 1.25; }
  .me-library { gap: 4px; }
}
.me-field input,
.me-field select {
  flex: 1;
  min-width: 0;
  padding: 4px 6px;
  border-radius: 6px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: inherit;
  font: inherit;
}
.me-field input:focus,
.me-field select:focus,
.me-panel textarea:focus {
  outline: none;
  border-color: var(--accent-border);
  box-shadow: var(--focus-ring);
}
.me-field em {
  font-style: normal;
  color: var(--muted-2);
}
.me-notice {
  padding: 7px 8px;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.5;
}
.me-notice.ok {
  color: var(--ok-text);
  background: var(--ok-soft);
  border: 1px solid var(--ok-border);
}
.me-notice.error {
  color: var(--err-text);
  background: var(--err-soft);
  border: 1px solid var(--err-border);
}
.me-panel textarea {
  width: 100%;
  min-height: 150px;
  resize: vertical;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--input-border);
  background: var(--input-bg);
  color: inherit;
  font: 11px/1.5 var(--font-mono);
  box-sizing: border-box;
}

.me-stage {
  grid-area: canvas;
  --me-edge: #cbd5e1;
  --me-groove: #475569;
  --me-center: rgba(248, 250, 252, 0.65);
  --me-machine-fill: rgba(148, 163, 184, 0.13);
  --me-machine-stroke: #cbd5e1;
  --me-grid-dot: rgba(100, 116, 139, 0.2);
  --me-panel-bg: rgba(255, 255, 255, 0.9);
  --me-panel-border: rgba(203, 213, 225, 0.9);
  --me-port: #16a34a;
  --me-port-soft: rgba(22, 163, 74, 0.16);
  --me-preview: #0284c7;
  --me-preview-soft: rgba(14, 165, 233, 0.14);
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  border-radius: 12px;
  overflow: hidden;
  isolation: isolate;
  background:
    radial-gradient(90% 75% at 50% 0%, var(--stage-glow), transparent 70%),
    linear-gradient(155deg, var(--stage-bg-1), var(--stage-bg-2));
}
:global([data-theme="dark"] .me-stage) {
  --me-edge: #334155;
  --me-groove: #0f172a;
  --me-center: rgba(226, 232, 240, 0.55);
  --me-machine-fill: rgba(56, 189, 248, 0.07);
  --me-machine-stroke: #334155;
  --me-grid-dot: rgba(148, 163, 184, 0.2);
  --me-panel-bg: rgba(15, 20, 29, 0.9);
  --me-panel-border: rgba(51, 65, 85, 0.9);
  --me-port: #34d399;
  --me-port-soft: rgba(52, 211, 153, 0.16);
  --me-preview: #38bdf8;
  --me-preview-soft: rgba(56, 189, 248, 0.14);
}
.me-svg {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  user-select: none;
  cursor: grab;
}
.me-svg.is-panning {
  cursor: grabbing;
}
.me-grid-dot {
  fill: var(--me-grid-dot);
}
.me-machine-base {
  fill: var(--me-machine-fill);
  stroke: var(--me-machine-stroke);
  stroke-width: 4;
  stroke-dasharray: 22 16;
}
.me-machine-inner {
  fill: none;
  stroke: var(--me-machine-stroke);
  stroke-width: 2.5;
  opacity: 0.7;
}
.me-machine-hub {
  fill: var(--me-machine-fill);
  stroke: var(--me-machine-stroke);
  stroke-width: 3;
}
.me-lift-shell {
  fill: rgba(34, 211, 238, 0.07);
  stroke: rgba(34, 211, 238, 0.58);
  stroke-width: 11;
  stroke-dasharray: 54 28;
}
.me-lift-inner {
  fill: none;
  stroke: rgba(34, 211, 238, 0.3);
  stroke-width: 4;
}
.me-end-shell {
  fill: rgba(245, 158, 11, 0.06);
  stroke: rgba(245, 158, 11, 0.52);
  stroke-width: 9;
  stroke-dasharray: 46 24;
}
.me-end-inner {
  fill: none;
  stroke: rgba(245, 158, 11, 0.28);
  stroke-width: 4;
}
.me-lift-mark {
  pointer-events: none;
}
.me-lift-badge-disc {
  fill: rgba(8, 47, 73, 0.94);
  stroke: #22d3ee;
  stroke-width: 10;
}
.me-lift-badge-arrow {
  fill: none;
  stroke: #a5f3fc;
  stroke-width: 14;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.me-lift-badge-text {
  fill: #ecfeff;
  font-family: var(--font-sans);
  font-size: 44px;
  font-weight: 700;
  letter-spacing: 2px;
}
.me-track-group {
  cursor: pointer;
  --rail-tone: #94a3b8;
}
.me-track-group polyline,
.me-preview polyline {
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.me-track-group polyline,
.me-preview polyline,
.me-inactive-lines polyline,
.me-dual-guide line {
  vector-effect: non-scaling-stroke;
}
.me-inactive-lines polyline {
  stroke-width: calc(var(--rail-width) * .75);
}
.me-track-group polyline.me-rail-hit {
  stroke: transparent;
  stroke-width: var(--rail-hit);
  pointer-events: stroke;
}
.me-dual-guide {
  stroke: var(--rail-tone);
  stroke-width: 16;
  fill: none;
  stroke-linejoin: round;
}
.me-dual-guide line {
  stroke-width: calc(var(--rail-width) * .6);
  stroke-dasharray: 7 5;
  opacity: .55;
}
.me-aux-rail { --rail-tone: #dc963e; }
.me-rail-edge {
  stroke: var(--me-edge);
  stroke-width: calc(var(--rail-width) + 2px);
  transition: stroke 0.15s ease;
}
.me-rail-body {
  stroke: var(--rail-tone);
  stroke-width: var(--rail-width);
  transition: filter 0.15s ease;
}
.me-rail-groove {
  stroke: var(--me-groove);
  stroke-width: calc(var(--rail-width) * .25);
  opacity: 0.72;
}
.me-rail-center {
  stroke: var(--me-center);
  stroke-width: .7px;
  stroke-dasharray: 4 4;
  opacity: 0.8;
}
.me-track-group:hover .me-rail-edge {
  stroke: var(--accent-border);
  stroke-width: calc(var(--rail-width) + 3px);
}
.me-track-group:hover .me-rail-body {
  filter: brightness(1.08);
}
.me-track-group.selected .me-rail-edge {
  stroke: var(--accent);
  stroke-width: calc(var(--rail-width) + 4px);
}
.me-track-group.selected .me-rail-body {
  filter: brightness(1.12) saturate(1.15);
}
.me-install { width: 100%; }
.me-install span { opacity: .88; font-size: 11px; }
.me-attachment {
  cursor: grab;
  outline: none;
  pointer-events: all;
  touch-action: none;
}
.me-attachment.dragging { cursor: grabbing; }
.me-attachment-hit { fill: transparent; pointer-events: all; }
.me-attachment.grouped, .me-rfid-count { cursor: pointer; }
.me-attachment.grouped .me-attachment-card { transform: scaleX(.1); fill: #2563eb; }
.me-attachment.grouped .me-attachment-lines { display: none; }
.me-rfid-count rect { fill: #1d4ed8; stroke: white; }
.me-rfid-count text { font: 600 11px var(--font-sans, sans-serif); fill: white; }
.me-pick-attachments { width: min(440px, 94vw); max-height: 90dvh; padding: 18px; margin: auto; background: var(--bg-elev); color: var(--text); border: 1px solid var(--line); border-radius: 12px; font-size: 14px; }
.me-pick-attachments::backdrop { background: #0f172a86; }
.me-pick-attachments :is(header, div button) { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.me-pick-attachments :is(p, small) { display: block; color: var(--muted); font-size: 12px; line-height: 1.65; }
.me-pick-attachments div { overflow-y: auto; max-height: 55dvh; }
.me-pick-attachments div button { background: transparent; color: inherit; text-align: left; width: 100%; padding: 8px; border: 1px solid transparent; border-radius: 6px; }
.me-pick-attachments div button span { overflow-wrap: anywhere; }
.me-pick-attachments div button > b { white-space: nowrap; text-align: right; }
.me-pick-attachments div button:hover { background: var(--bg-hover); }
.me-pick-attachments div button[aria-current] { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent-text); }
.me-attachment-card, .me-mark-plate { fill: #f8fafc; stroke: #2563eb; stroke-width: 3; }
.me-attachment-lines { fill: none; stroke: #1e3a8a; stroke-width: 2; pointer-events: none; }
.me-mark-base { stroke: #a855f7; stroke-width: 7; stroke-linecap: round; }
.me-mark-plate { fill: #f3e8ff; stroke: #9333ea; }
.me-sensor-bracket { fill: none; stroke: #64748b; stroke-width: 8; stroke-linecap: square; stroke-linejoin: round; }
.me-sensor-body { fill: #e2e8f0; stroke: #475569; stroke-width: 3; }
.me-sensor-lens { fill: #22c55e; stroke: #166534; stroke-width: 2; }
.me-attachment.selected :is(.me-attachment-card, .me-mark-plate, .me-sensor-body) { stroke: #f59e0b; stroke-width: 5; filter: drop-shadow(0 0 6px rgba(245,158,11,.55)); }
.me-attachment:focus-visible .me-attachment-hit { fill: rgba(245,158,11,.08); stroke: #f59e0b; stroke-width: 2; }
.me-preview {
  opacity: 1;
}
.me-transfer-guide {
  fill: none;
  pointer-events: none;
  stroke: var(--rail-tone, var(--me-preview));
  stroke-dasharray: 5 5;
  stroke-width: 2px;
  vector-effect: non-scaling-stroke;
  opacity: .8;
}
.me-preview-ports circle {
  stroke: var(--me-preview);
  fill: var(--me-panel-bg);
  stroke-width: 2px;
  vector-effect: non-scaling-stroke;
}
.me-preview-edge {
  stroke: var(--me-preview);
  stroke-width: calc(var(--rail-width) + 4px);
  stroke-opacity: 0.22;
}
.me-preview-body {
  stroke: var(--me-preview);
  stroke-width: var(--rail-width);
  stroke-opacity: 0.42;
}
.me-preview-flow {
  stroke: #e0f2fe;
  stroke-width: 1px;
  stroke-opacity: 0.95;
  stroke-dasharray: 5 4;
  animation: me-flow 1.1s linear infinite;
}
@keyframes me-flow {
  to {
    stroke-dashoffset: -18;
  }
}
@media (prefers-reduced-motion: reduce) {
  .me-preview-flow {
    animation: none;
  }
  .me-library-item,
  .me-rail-edge,
  .me-rail-body {
    transition: none;
  }
}

.me-wire-line {
  pointer-events: none;
}
.me-wire-line line {
  stroke: var(--me-preview);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-dasharray: 7 5;
  opacity: 0.9;
}
.me-wire-line.ready line {
  stroke: #34d399;
}
.me-wire-line.invalid line {
  stroke: var(--err-text);
}
.me-wire-snap-ring {
  fill: rgba(52, 211, 153, 0.14);
  stroke: #34d399;
  stroke-width: 2;
}
.me-resize-handles {
  pointer-events: none;
}
.me-resize-handle {
  pointer-events: all;
  cursor: grab;
  outline: none;
  touch-action: none;
}
.me-resize-handle.active,
.me-resize-handle:active {
  cursor: grabbing;
}
.me-resize-hit {
  fill: transparent;
}
.me-resize-stem {
  stroke: var(--me-preview);
  stroke-width: 2;
  stroke-dasharray: 4 3;
  opacity: 0.85;
  pointer-events: none;
}
.me-resize-knob {
  fill: var(--me-panel-bg);
  stroke: var(--me-preview);
  stroke-width: 2.4;
  transition: fill 0.12s ease, stroke 0.12s ease;
  pointer-events: none;
}
.me-resize-glyph {
  fill: none;
  stroke: var(--me-preview);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.me-resize-handle:hover .me-resize-knob,
.me-resize-handle.active .me-resize-knob {
  fill: var(--me-preview);
}
.me-resize-handle:hover .me-resize-glyph,
.me-resize-handle.active .me-resize-glyph {
  stroke: #fff;
}
.me-resize-handle:focus-visible .me-resize-knob {
  stroke: var(--accent);
  stroke-width: 3;
}
.me-resize-handle.invalid .me-resize-stem {
  stroke: var(--err-text);
}
.me-resize-handle.invalid .me-resize-knob {
  stroke: var(--err-text);
}
.me-resize-handle.invalid .me-resize-glyph {
  stroke: var(--err-text);
}

.me-port {
  cursor: pointer;
  outline: none;
}
.me-port-hit {
  fill: transparent;
  pointer-events: all;
}
.me-port-ring {
  fill: var(--me-port-soft);
  stroke: var(--me-port);
  stroke-width: 2.5;
  transition: stroke 0.12s ease, fill 0.12s ease, r 0.12s ease;
}
.me-port-core {
  fill: var(--me-port);
  transition: fill 0.12s ease;
}
.me-port-arrow {
  stroke: var(--me-port);
  stroke-width: 2.6;
  fill: var(--me-port);
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.me-port:hover .me-port-ring,
.me-port.hovered .me-port-ring {
  stroke: var(--me-preview);
  fill: var(--me-preview-soft);
}
.me-port:hover .me-port-core,
.me-port.hovered .me-port-core,
.me-port:hover .me-port-arrow,
.me-port.hovered .me-port-arrow {
  fill: var(--me-preview);
  stroke: var(--me-preview);
}
.me-port-pulse {
  fill: none;
  stroke: var(--me-preview);
  stroke-width: 1.8;
  stroke-dasharray: 5 4;
  opacity: 0.9;
  transform-box: fill-box;
  transform-origin: center;
  animation: me-port-pulse 1.4s ease-in-out infinite;
}
@keyframes me-port-pulse {
  50% {
    transform: scale(1.18);
    opacity: 0.55;
  }
}
.me-port.picked .me-port-ring {
  stroke: #f59e0b;
  fill: rgba(245, 158, 11, 0.18);
}
.me-port.picked .me-port-core,
.me-port.picked .me-port-arrow {
  fill: #f59e0b;
  stroke: #f59e0b;
}

.me-toolbar,
.me-canvas-status,
.me-placement-tip,
.me-canvas-legend {
  position: absolute;
  z-index: 3;
  border: 1px solid var(--me-panel-border);
  background: var(--me-panel-bg);
  backdrop-filter: blur(10px);
  box-shadow: var(--shadow-sm);
  color: var(--muted);
  font-size: 11px;
}
.me-toolbar {
  top: 12px;
  left: 12px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: calc(100% - 24px);
  padding: 4px;
  border-radius: 10px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.me-toolbar button {
  height: 26px;
  min-width: 27px;
  padding: 0 7px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-2);
  font: 600 13px/1 var(--font-sans);
  cursor: pointer;
}
.me-toolbar button:hover {
  background: var(--bg-hover);
  color: var(--accent-text);
}
.me-toolbar button:focus-visible {
  outline: 2px solid var(--accent-border);
  outline-offset: 1px;
}
.me-toolbar button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  background: transparent;
  color: var(--muted);
}
.me-toolbar .me-undo-btn,
.me-toolbar .me-redo-btn,
.me-toolbar .me-pending-btn {
  padding: 0 8px;
  font-size: 11px;
  white-space: nowrap;
}
.me-toolbar .me-pending-btn.active {
  background: var(--accent-soft);
  color: var(--accent-text);
  box-shadow: inset 0 0 0 1px var(--accent-border);
}
.me-toolbar .me-fit-btn {
  padding: 0 9px;
  font-size: 11px;
  font-weight: 600;
}
.me-zoom-value {
  min-width: 38px;
  text-align: center;
  color: var(--text-2);
  font: 600 10.5px/1 var(--font-mono);
}
.me-toolbar-sep {
  width: 1px;
  height: 16px;
  margin: 0 3px;
  background: var(--line);
}
.me-save-row {
  display: flex;
  align-items: stretch;
  gap: 6px;
}
.me-save-row input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--input-border);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text-2);
  font: inherit;
}
.me-save-row input:focus-visible {
  outline: 2px solid var(--accent-border);
  outline-offset: 1px;
}
.me-save-row .btn {
  flex: 0 0 auto;
  height: 30px;
  padding: 0 9px;
}
.me-save-message {
  margin: 0;
}
.me-save-empty {
  padding: 7px 8px;
  border: 1px dashed var(--line);
  border-radius: 8px;
}
.me-save-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 176px;
  margin: 0;
  padding: 0 2px 0 0;
  overflow-y: auto;
}
.me-save-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 7px;
  border: 1px solid var(--input-border);
  border-radius: 8px;
  background: var(--bg-elev);
}
.me-save-item.active {
  border-color: var(--accent-border);
  background: var(--accent-soft);
}
.me-save-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.me-save-meta b {
  overflow: hidden;
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me-save-meta em {
  color: var(--muted);
  font-size: 10px;
  font-style: normal;
  white-space: nowrap;
}
.me-save-actions {
  flex: 0 0 auto;
  display: flex;
  gap: 4px;
}
.me-save-actions .btn {
  min-height: 24px;
  padding: 0 6px;
  font-size: 10.5px;
}
.me-save-confirm {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  padding: 7px;
  border: 1px solid var(--warn-border);
  border-radius: 8px;
  background: var(--warn-soft);
  color: var(--warn-text);
  font-size: 10.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.me-save-delete-confirm {
  flex: 1 1 100%;
}
.me-save-confirm-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 5px;
}
.me-save-confirm-actions .btn {
  min-height: 24px;
  padding: 0 7px;
  font-size: 10.5px;
}
.me-save-item:has(.me-save-delete-confirm) {
  flex-wrap: wrap;
  align-items: stretch;
}
.me-canvas-status {
  /* 工具栏宽度会随撤销/待放件等按钮变化；状态条固定另起一行，避免中等桌面画布或放大字号时互相压住。 */
  top: 52px;
  right: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: calc(100% - 24px);
  padding: 8px 11px;
  border-radius: 999px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.me-canvas-status b {
  color: var(--text-2);
  font-weight: 650;
}
.me-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--me-port);
  box-shadow: 0 0 0 3px var(--me-port-soft);
  margin-right: 3px;
}
.me-dot-sep {
  opacity: 0.45;
}
.me-placement-tip {
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 5px;
  max-width: calc(100% - 40px);
  padding: 9px 14px;
  border-radius: 12px;
  color: var(--muted);
  line-height: 1.45;
  text-align: center;
}
.me-placement-tip b {
  color: var(--text-2);
  font-weight: 650;
}
.me-placement-tip.active {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-text);
}
.me-placement-tip.active b {
  color: var(--accent-text);
}
.me-placement-tip.active b.me-overrun {
  color: var(--warn-text);
  background: var(--warn-soft);
  padding: 2px 5px;
  border-radius: 4px;
}
.me-placement-tip.error {
  border-color: var(--err-border);
  background: var(--err-soft);
  color: var(--err-text);
}
.me-placement-tip.picking {
  border-color: var(--warn-border);
  background: var(--warn-soft);
  color: var(--warn-text);
}
.me-canvas-legend {
  left: 12px;
  bottom: 16px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 9px;
  font-size: 10.5px;
}
.me-canvas-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.me-canvas-legend i {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
.me-legend-port {
  border: 2px solid var(--me-port);
  background: var(--me-port-soft);
}
.me-legend-preview {
  border: 2px dashed var(--me-preview);
  background: var(--me-preview-soft);
}
/* T 形支线：淡蓝连续可接驳区段负责起笔/落在中段，独立刻度只提示常用落点，避免密集菱形抢占命中。 */
.me-library-tap .me-lib-icon {
  color: #0ea5e9;
}
.me-tap-badge {
  flex: 0 0 auto;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(14, 165, 233, 0.12);
  color: #0284c7;
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1.35;
  white-space: nowrap;
}
.me-library-item.active .me-tap-badge {
  background: var(--bg-elev);
}
.me-tap-manage {
  margin-bottom: 7px;
  padding: 7px 8px;
  border: 1px dashed var(--accent-border);
  border-radius: 9px;
  background: var(--accent-soft);
}
.me-tap-manage .me-hint {
  margin: 4px 0 6px;
}
.me-tap-zone {
  stroke: var(--me-preview);
  /* 与刻度同处屏幕坐标层：命中带用约 24px 的可见宽度，不能沿用世界毫米宽度。 */
  stroke-width: 24;
  stroke-linecap: round;
  stroke-opacity: 0.17;
  pointer-events: stroke;
  cursor: crosshair;
  touch-action: none;
  transition: stroke-opacity 0.15s ease;
}
.me-tap-zone:hover,
.me-tap-zone.active {
  stroke-opacity: 0.42;
}
.me-tap-candidates.dragging .me-tap-zone {
  cursor: grabbing;
}
.me-tap-ticks,
.me-tap-leader {
  pointer-events: none;
}
.me-tap-tick path {
  fill: var(--me-panel-bg);
  stroke: #0ea5e9;
  stroke-width: 1.5;
  transition: fill 0.12s ease, stroke 0.12s ease;
}
.me-tap-tick.origin path {
  stroke-width: 2.2;
  fill: #0ea5e9;
}
.me-tap-tick.active path {
  fill: var(--me-preview);
  stroke: #e0f2fe;
  stroke-width: 2.2;
}
.me-tap-leader line {
  stroke: var(--me-preview);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-dasharray: 7 5;
  opacity: 0.92;
}
.me-tap-leader-ring {
  fill: rgba(56, 189, 248, 0.12);
  stroke: var(--me-preview);
  stroke-width: 2;
}
.me-tap-leader-origin {
  fill: #0ea5e9;
  stroke: #e0f2fe;
  stroke-width: 2;
}
.me-tap-leader.ready line {
  stroke: #22c55e;
}
.me-tap-leader.ready .me-tap-leader-ring {
  stroke: #22c55e;
  fill: rgba(34, 197, 94, 0.15);
}
.me-tap-leader.invalid line {
  stroke: var(--err-text);
}
.me-tap-leader.invalid .me-tap-leader-ring {
  stroke: var(--err-text);
  fill: var(--err-soft);
}
.me-preview.me-tap-branch-preview .me-preview-edge {
  stroke: #22c55e;
  stroke-opacity: 0.22;
}
.me-preview.me-tap-branch-preview .me-preview-body {
  stroke: #22c55e;
  stroke-opacity: 0.42;
}
.me-preview.me-tap-branch-preview .me-preview-flow {
  stroke: #ecfdf5;
}
.me-port.is-tap-port .me-port-ring {
  fill: rgba(14, 165, 233, 0.14);
  stroke: #0891b2;
}
.me-port.is-tap-port .me-port-core {
  fill: #0891b2;
}
.me-port.is-tap-port.hovered .me-port-ring,
.me-port.is-tap-port:hover .me-port-ring {
  fill: rgba(34, 211, 238, 0.2);
  stroke: #0ea5e9;
}
.me-port.is-tap-port .me-port-pulse {
  fill: rgba(34, 211, 238, 0.14);
  stroke: #0ea5e9;
}
.me-port.tap-tool {
  cursor: crosshair;
}
.me-port.tap-tool .me-port-hit {
  cursor: grab;
}
.me-port.passive {
  opacity: 0.42;
  pointer-events: none;
}
.me-port.passive .me-port-hit {
  pointer-events: none;
}
.me-legend-tap {
  border-radius: 1px !important;
  background: #0ea5e9;
  transform: rotate(45deg);
}
.me-placement-tip.me-tap-tip {
  max-width: min(760px, calc(100% - 32px));
}

@media (max-width: 1400px) {
  .me-canvas-legend {
    display: none;
  }
  .me-canvas-status {
    top: 52px;
    max-width: calc(100% - 24px);
  }
}

@media(max-width: 1100px){
  .me-editor-root {height: calc(100dvh - 132px); min-height:560px; flex:1 1 auto}
  .me-editor-root.me-focus {height:100dvh;min-height:0}
  .me-stage {min-height:0; height:auto; width:100%}
  .me-canvas-status {top:55px}
  .me-editor-root .me-properties-panel,.me-editor-root .me-panel {max-height:100%;min-height:0}
}
@media(max-width:860px){
  .me-editor-root,.me-editor-root[data-panel] {height:auto;grid-template-columns:minmax(0,1fr);grid-template-areas:'bar' 'tools' 'canvas' 'foot' 'properties';grid-template-rows:auto auto clamp(380px,55dvh,600px) auto auto;width:100%}
  .me-editor-root.me-focus {grid-template-rows:auto auto minmax(250px,1fr) auto auto;min-height:100dvh}
  .me-editor-root .me-panel,.me-editor-root .me-properties-panel {max-height:320px}
  .workbar,.edit-foot {padding:7px;gap:5px}
  .workbar select {max-width:42%}
  .bar-space {display:none}
  .me-toolbar {left:6px;max-width:calc(100% - 12px)}
  .me-toolbar .me-fit-btn {white-space:nowrap}
  .me-editor-root .me-placement-tip {font-size:11px;bottom:8px}
  .edit-commands {flex:1 1 auto}
}
@media(max-width:420px){
  .me-toolbar {gap:1px;padding:3px}
  .me-toolbar .me-toolbar-sep {margin:0 1px}
  .me-toolbar .me-zoom-value {min-width:32px}
  .me-toolbar :is(.me-undo-btn,.me-redo-btn) {font-size:16px;padding-inline:4px}
  .me-toolbar :is(.me-undo-btn,.me-redo-btn) span {display:none}
  .me-toolbar :is(.me-fit-btn,.me-pending-btn) {padding-inline:4px}
}
</style>

