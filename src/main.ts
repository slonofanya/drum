import './style.css';
import { mountStudio } from './studio/app';
import { runMigration } from './studio/migrate';
import { registerSw } from './sw-register';

runMigration();
mountStudio(document.getElementById('app')!);
registerSw();
