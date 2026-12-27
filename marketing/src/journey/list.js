// The "Shops on WYNKIE now" list on the page.
import { liveShops } from './shops.js';

const liveSection = document.querySelector('#live-shops');
const liveList = document.querySelector('#live-shops-list');

function text(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  return element;
}

function listShops(shops) {
  if (!shops.length) return;
  liveList.replaceChildren(...shops.slice(0, 8).map((shop) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = shop.href;
    const face = text('span', 'shop-face', shop.name.trim()[0].toUpperCase());
    face.setAttribute('aria-hidden', 'true');
    if (shop.photo) {
      const image = new Image(64, 64);
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('load', () => face.replaceChildren(image));
      image.src = shop.photo;
    }
    const about = document.createElement('span');
    about.append(text('strong', '', shop.name), text('small', '', shop.text));
    link.append(face, about, text('span', 'shop-go', 'Visit shop'));
    item.append(link);
    return item;
  }));
  liveSection.hidden = false;
}

liveShops().then(listShops).catch(() => { /* The rest of the page does not need the list. */ });
