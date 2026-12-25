import './style.css';
import { mountStudio } from './studio/app';
import { runMigration } from './studio/migrate';
import { registerSw } from './sw-register';
import { initSync } from './sync';

runMigration();
initSync();
mountStudio(document.getElementById('app')!);
registerSw();
