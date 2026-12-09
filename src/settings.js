'use strict';
const fields = ['width', 'bubbleWidth', 'fontSize', 'bubbleGap', 'durationMs', 'fadeMs'];
let animations = [];
function apply(settings) {
  for (const field of fields) {
    document.getElementById(field).value = settings[field];
    document.getElementById(`${field}-value`).textContent = `${settings[field]}${field.endsWith('Ms') ? ' ms' : ' px'}`;
  }
}
function renderActions() {
  const search = document.getElementById('search').value.trim();
  const category = document.getElementById('category').value;
  const container = document.getElementById('animations');
  container.replaceChildren();
  for (const item of animations.filter((entry) => (!search || entry.label.includes(search)) && (!category || entry.category === category))) {
    const button = document.createElement('button');
    button.textContent = item.label;
    button.type = 'button';
    button.addEventListener('click', () => window.appearance.preview(item.file));
    container.append(button);
  }
}
for (const field of fields) document.getElementById(field).addEventListener('input', async (event) => {
  try { apply(await window.appearance.update({ [field]: Number(event.target.value) })); }
  catch { document.getElementById('status').textContent = '保存失败，请检查本机配置目录是否可写。'; }
});
document.getElementById('reset').addEventListener('click', async () => apply(await window.appearance.reset()));
document.getElementById('preview').addEventListener('click', () => window.appearance.preview());
document.getElementById('search').addEventListener('input', renderActions);
document.getElementById('category').addEventListener('change', renderActions);
window.appearance.onChange(apply);
window.appearance.onSaveError(() => { document.getElementById('status').textContent = '保存失败：当前调整仅在本次运行有效，请检查本机配置目录权限。'; });
window.appearance.get().then((data) => {
  apply(data.settings);
  animations = data.animations;
  document.getElementById('count').textContent = `共 ${animations.length} 个动作`;
  for (const name of [...new Set(animations.map((item) => item.category || '其他'))]) {
    const option = document.createElement('option'); option.value = name; option.textContent = name;
    document.getElementById('category').append(option);
  }
  renderActions();
});
