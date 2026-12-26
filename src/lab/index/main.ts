import './style.css';
import { CATALOG } from '../../catalog';
import { h } from '../../dom';

const BASE = import.meta.env.BASE_URL;

document.getElementById('app')!.append(
  h('a', { class: 'back', href: BASE }, '← Studio'),
  h('h1', {}, 'Лабораторія'),
  h('p', { class: 'mut' }, 'Експериментальні варіанти «Слухай» — прототипи розпізнавання ударів.'),
  h('p', {}, h('a', { class: 'back', href: `${BASE}links/` }, 'Усі посилання проєкту →')),
  h('div', { class: 'note small' }, 'Мікрофон працює лише по HTTPS/localhost.'),
  ...CATALOG.filter((v) => v.letter).map((v) => h('section', { class: 'card' },
    h('h2', {}, `${v.letter} · ${v.name}`, h('span', { class: 'badge' }, v.status)),
    h('p', {}, h('b', {}, 'Ідея: '), v.description),
    h('p', { class: 'mut small' }, h('b', {}, 'Технологія: '), v.tech),
    h('div', { class: 'actions' },
      h('a', { class: 'btn primary', href: BASE + v.href }, 'Відкрити'),
      v.demo ? h('a', { class: 'btn', href: BASE + v.demo }, 'Демо-режим') : null))),
);
