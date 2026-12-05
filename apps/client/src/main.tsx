import { createRoot } from 'react-dom/client';
import { SurveyPage } from './SurveyPage.js';
import '@ie/ui-kit/style.css';
import './style.css';

createRoot(document.getElementById('root')!).render(<SurveyPage/>);
