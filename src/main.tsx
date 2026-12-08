import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installWorkspaceFetch } from './utils/workspaceStorage';

installWorkspaceFetch();
createRoot(document.getElementById('root')!).render(<App />);
