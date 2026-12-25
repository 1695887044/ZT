// SP22 Patch 6 原生导出结构来自本项目的单控件 WebVisu 页面。
// 空父节点将导入位置交给工程方选择。由 IDE 在导入时生成可视化程序和方法。
const defaults = [
  [571893170, 'string', ''],
  [2812299069, 'uint', 4294967295], [494569607, 'uint', 4278190080], [3719097617, 'int', 0],
  // X、Y、宽、高、中心 X、中心 Y，页面尺寸为 1440 × 900。
  [1649127785, 'int', 10], [357335551, 'int', 10], [2422045748, 'int', 1420],
  [2134141914, 'int', 880], [550940142, 'int', 720], [1473355128, 'int', 450],
  [493260384, 'uint', 4294967295], [135947015, 'uint', 4278190080], [2678395525, 'uint', 1],
  [2340015797, 'string', 'HCENTER'], [2565699834, 'string', 'VCENTER'], [390574330, 'string', '']
]

// HTTP 局域网页面也可使用 getRandomValues。
function guid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return hex.replace(/(.{8})(.{4})(.{4})(.{4})(.+)/, '$1-$2-$3-$4-$5')
}

export function nativeNames(control) {
  const suffix = control.slice('RGVScene'.length)
  return { gvl: 'GVL_Rgv' + suffix, page: 'Visu_Rgv' + suffix }
}

function member([id, type, value]) {
  return `                  <Single Type="{c694e3a2-5c0b-4177-ab35-cb06bd5a6a02}" Method="IArchivable">
                    <Single Name="Id" Type="long">${id}</Single>
                    <Single Name="Value" Type="${type}">${value}</Single>
                  </Single>`
}

export function nativeImport({ control, company, variables, declaration, crc32 }) {
  const { gvl, page } = nativeNames(control)
  const gvlGuid = guid(), pageGuid = guid()
  const ticks = (BigInt(Date.now()) + 62135596800000n) * 10000n
  // SP22 用属性名的 CRC32 寻址。XML 中分配的节点序号只用于属性树。
  const encoder = new TextEncoder()
  const ids = new Set(defaults.map(row => row[0]))
  const names = new Set()
  const inputs = variables.map(({ variableName }) => {
    const id = crc32(encoder.encode(variableName))
    if (!/^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(variableName) || names.has(variableName.toLowerCase()) || ids.has(id))
      throw Error('WebVisu 属性名称无效或与已有属性冲突，请核对 ' + variableName)
    names.add(variableName.toLowerCase())
    ids.add(id)
    return [id, 'string', gvl + '.' + variableName]
  })
  const members = [defaults[0], ...inputs, ...defaults.slice(1)].map(member).join('\n')
  return `<ExportFile>
  <StructuredView Guid="{d9b2b2cc-ea99-4c3b-aa42-1e5c49e65b84}">
<Single xml:space="preserve" Type="{3daac5e4-660e-42e4-9cea-3711b98bfb63}" Method="IArchivable">
  <Null Name="Profile" />
  <List2 Name="EntryList">
    <Single Type="{6198ad31-4b98-445c-927f-3258a0e82fe3}" Method="IArchivable">
      <Single Name="IsRoot" Type="bool">True</Single>
      <Single Name="MetaObject" Type="{81297157-7ec9-45ce-845e-84cab2b88ade}" Method="IArchivable">
        <Single Name="Guid" Type="System.Guid">${gvlGuid}</Single>
        <Single Name="ParentGuid" Type="System.Guid">00000000-0000-0000-0000-000000000000</Single>
        <Single Name="Name" Type="string">${gvl}</Single>
        <Dictionary Type="{2c41fa04-1834-41c1-816e-303c7aa2c05b}" Name="Properties" />
        <Single Name="TypeGuid" Type="System.Guid">ffbfa93a-b94d-45fc-a329-229860183b1d</Single>
        <Array Name="EmbeddedTypeGuids" Type="System.Guid">
          <Single Type="System.Guid">a9ed5b7e-75c5-4651-af16-d2c27e98cb94</Single>
        </Array>
        <Single Name="Timestamp" Type="long">${ticks}</Single>
      </Single>
      <Single Name="Object" Type="{ffbfa93a-b94d-45fc-a329-229860183b1d}" Method="IArchivable">
        <Single Name="Interface" Type="{a9ed5b7e-75c5-4651-af16-d2c27e98cb94}" Method="IArchivable">
          <Single Name="TextDocument" Type="{f3878285-8e4f-490b-bb1b-9acbb7eb04db}" Method="IArchivable">
            <Single Name="TextBlobForSerialisation" Type="string">${declaration}</Single>
            <Single Name="LineInfoPersistence" Type="string">${gvlGuid}_Decl_LineIds</Single>
          </Single>
        </Single>
        <Null Name="NetVarProperties" />
        <Single Name="ParameterList" Type="bool">False</Single>
        <Single Name="AddAttributeSubsequent" Type="bool">False</Single>
      </Single>
      <Single Name="ParentSVNodeGuid" Type="System.Guid">00000000-0000-0000-0000-000000000000</Single>
      <Array Name="Path" Type="string" />
      <Single Name="Index" Type="int">-1</Single>
    </Single>
    <Single Type="{6198ad31-4b98-445c-927f-3258a0e82fe3}" Method="IArchivable">
      <Single Name="IsRoot" Type="bool">True</Single>
      <Single Name="MetaObject" Type="{81297157-7ec9-45ce-845e-84cab2b88ade}" Method="IArchivable">
        <Single Name="Guid" Type="System.Guid">${pageGuid}</Single>
        <Single Name="ParentGuid" Type="System.Guid">00000000-0000-0000-0000-000000000000</Single>
        <Single Name="Name" Type="string">${page}</Single>
        <Dictionary Type="{2c41fa04-1834-41c1-816e-303c7aa2c05b}" Name="Properties">
          <Entry>
            <Key>
              <Single Type="System.Guid">477d844b-9b2a-407e-90a4-d36fd6dde2fc</Single>
            </Key>
            <Value>
              <Single Type="{477d844b-9b2a-407e-90a4-d36fd6dde2fc}" Method="IArchivable">
                <Single Name="VisuUsageType" Type="int">0</Single>
                <Single Name="SizeX" Type="int">1440</Single>
                <Single Name="SizeY" Type="int">900</Single>
                <Single Name="IsStartVisu" Type="bool">False</Single>
                <Single Name="VisuSizeMode" Type="{34718b76-91f6-43de-8c65-b77e0b1ee621}">AutoDetect</Single>
                <Single Name="Internal" Type="bool">False</Single>
                <Single Name="DialogIsOpaque" Type="bool">False</Single>
                <Single Name="DialogIsOpaqueIsSet" Type="bool">False</Single>
                <Single Name="UseParentSizeProperties" Type="bool">True</Single>
                <Null Name="ToolboxCategory" />
                <Null Name="ToolboxImageId" />
                <Single Name="IsCustomCategory" Type="bool">False</Single>
              </Single>
            </Value>
          </Entry>
        </Dictionary>
        <Single Name="TypeGuid" Type="System.Guid">f18bec89-9fef-401d-9953-2f11739a6808</Single>
        <Null Name="EmbeddedTypeGuids" />
        <Single Name="Timestamp" Type="long">${ticks}</Single>
      </Single>
      <Single Name="Object" Type="{f18bec89-9fef-401d-9953-2f11739a6808}" Method="IArchivable">
        <Null Name="LastVisuLanguageModelEntry" />
        <Single Name="UniqueIdGenerator" Type="string">1</Single>
        <Single Name="VisualElemList" Type="{f285c9a3-7019-446b-b98c-ccec3a0af8fa}" Method="IArchivable">
          <List Name="VisualElementList" Type="{ef9d0b20-c96e-48db-b361-2ded4063150e}">
            <Single Type="{f86c2928-8614-4cca-824b-e819ac4d58c4}" Method="IArchivable">
              <Array Name="ConfiguredComplexInputs" Type="{1de566f6-72a7-494c-9353-9a418172c96e}" />
              <List Name="Elements" Type="System.Collections.ArrayList" />
              <Null Name="VisualElementDescription" />
              <Single Name="VisualElemMemberList" Type="{17e26cd1-bb9b-47fe-a3d5-18fcd63b9c96}" Method="IArchivable">
                <List Name="VisualElemMemberList" Type="{a4b83bea-3742-489c-9fe8-d96d68dba7ab}">
${members}
                </List>
              </Single>
              <Single Name="VisualElementName" Type="string">${control}</Single>
              <Single Name="VisualElementTypeName" Type="string">${control}_${company}</Single>
              <Single Name="VisualElementIsRectangle" Type="bool">True</Single>
              <Single Name="VisualElementIdentifier" Type="string">RGV3D</Single>
              <Null Name="VisualElementOfflinePaintCommands" />
              <Null Name="VisualElementFrameInformation" />
              <Dictionary Type="System.Collections.Hashtable" Name="VisualElementInputActions" />
              <Single Name="VisualElementIdentification" Type="System.Guid">${guid()}</Single>
              <Single Name="VisualElementOwningObjectGuid" Type="System.Guid">${pageGuid}</Single>
              <Array Name="LMGuids" Type="System.Guid" />
              <Dictionary Type="System.Collections.Hashtable" Name="SubElements" />
              <Single Name="VisualElementId" Type="int">0</Single>
              <List Name="UserManagementAccessRights" Type="System.Collections.ArrayList" />
              <Single Name="AnimationDuration" Type="string">0</Single>
              <Single Name="BringToForeground" Type="string"></Single>
              <Single Name="ElementVersion" Type="byte">1</Single>
              <Null Name="TabOrder" />
            </Single>
          </List>
          <Single Name="BackgroundBitmapId" Type="string"></Single>
          <Single Name="BackgroundColor" Type="int">16777215</Single>
          <Single Name="Background" Type="{1038f12c-dd4b-4f96-87a3-a350fe8f3552}" Method="IArchivable">
            <Null Name="BgGradient" />
            <Null Name="BgNamedColor" />
            <Single Name="BgBmpId" Type="string"></Single>
            <Single Name="BgUseBmp" Type="bool">False</Single>
            <Single Name="BgColor" Type="bool">False</Single>
            <Single Name="BgUseColor" Type="int">16777215</Single>
            <Single Name="BgUseGradient" Type="bool">False</Single>
          </Single>
          <Single Name="AllElementsHaveDynamicVisibility" Type="bool">False</Single>
        </Single>
        <Null Name="GeneratedLMMDescriptions" />
        <Single Name="LastUsedIdForIdentifier" Type="int">0</Single>
        <Single Name="TextDocument" Type="{f3878285-8e4f-490b-bb1b-9acbb7eb04db}" Method="IArchivable">
          <Single Name="TextBlobForSerialisation" Type="string">VAR_IN_OUT

END_VAR</Single>
          <Null Name="LineInfoPersistence" />
        </Single>
        <Single Name="GvlCreated" Type="bool">False</Single>
        <Null Name="LMEntry" />
        <Single Name="ProfileCompatibilityId" Type="long">4140216668</Single>
        <Single Name="LMVerMinor" Type="int">0</Single>
        <Single Name="LMVerMajor" Type="int">1</Single>
        <Single Name="Hotkeys" Type="{6b108d46-58af-4e41-a3f4-174d8f160cc4}" Method="IArchivable">
          <Single Name="IdMin" Type="long">481037385728</Single>
          <Single Name="IdMax" Type="long">549755813887</Single>
          <Single Name="Id" Type="long">481037385728</Single>
          <Single Name="IdMask" Type="long">549754765312</Single>
          <Single Name="IdStep" Type="long">1048576</Single>
          <List2 Name="Inputs" />
        </Single>
        <Single Name="VisuSizeManager" Type="{5f612b0e-b404-455f-8177-27864e9f5332}" Method="IArchivable">
          <Null Name="Size" />
          <Single Name="Version" Type="int">2</Single>
        </Single>
        <Null Name="FrameInterfaceDataModel" />
      </Single>
      <Single Name="ParentSVNodeGuid" Type="System.Guid">00000000-0000-0000-0000-000000000000</Single>
      <Array Name="Path" Type="string" />
      <Single Name="Index" Type="int">-1</Single>
    </Single>
  </List2>
  <Null Name="ProfileName" />
</Single>
  </StructuredView>
</ExportFile>
`
}
