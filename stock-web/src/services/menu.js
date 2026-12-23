import axios from 'axios';

export function getMenu() {
  return axios.get('/operate/menu');
}

// 前端根据 pid 构造树（菜单节点带 _id / pid / link / icon / name）
// 顶级菜单的 pid 可能是 null / undefined / ''，统一视为根节点
const isRoot = pid => pid === undefined || pid === null || pid === '';
const samePid = (a, b) => (isRoot(a) && isRoot(b)) || (!isRoot(a) && !isRoot(b) && String(a) === String(b));

export function getTree(data, level = 0, pid = null) {
  let tree = [];
  data.forEach(item => {
    if (samePid(item.pid, pid)) {
      const node = { ...item, level };
      node.children = getTree(data, level + 1, item._id);
      tree.push(node);
    }
  });
  return tree;
}
