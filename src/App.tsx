import { useEffect, useState } from 'react';
import { CustomerApp } from './components/CustomerApp.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';

function detectRoute(): 'customer' | 'admin' {
  const path = window.location.pathname.toLowerCase();
  if (path === '/admin' || path === '/admin/' || path.startsWith('/qr-admin')) {
    return 'admin';
  }
  return 'customer';
}

export default function App() {
  const [route, setRoute] = useState<'customer' | 'admin'>(() => detectRoute());

  useEffect(() => {
    const onPop = () => setRoute(detectRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (next: 'customer' | 'admin') => {
    const targetPath = next === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(next);
  };

  if (route === 'admin') {
    return <AdminDashboard onBackToCustomer={() => navigate('customer')} />;
  }

  return <CustomerApp onOpenAdmin={() => navigate('admin')} />;
}
