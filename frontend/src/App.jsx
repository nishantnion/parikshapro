import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './hooks/useAuth';
import { LoadingProvider } from './hooks/useLoading';
import AppRoutes from './routes';
import './styles/global.css';

// The route table, the shell choice and the auth guards all live in routes.jsx
// now. This file is just the provider stack.
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <LoadingProvider>
          <Toaster
            position="top-center"
            toastOptions={{
              style: {
                background: 'var(--surface2)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--r-md)',
                fontFamily: "'DM Sans', sans-serif",
                fontSize: 15,
              },
              duration: 3000,
            }}
          />
          <AppRoutes />
        </LoadingProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
