import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { SiteAccessGate } from './components/SiteAccessGate';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { GuidePage } from './pages/GuidePage';
import { ImportPage } from './pages/ImportPage';
import { MyPage } from './pages/MyPage';
import { LatestDiffPage } from './pages/LatestDiffPage';
import { HistoryPage } from './pages/HistoryPage';
import { UsersListPage } from './pages/UsersListPage';
import { UserProfilePage } from './pages/UserProfilePage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  return (
    <SiteAccessGate>
      <AuthProvider>
        <BrowserRouter>
          <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
            <Navbar />
            <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6 sm:py-8">
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/signup" element={<SignupPage />} />
                <Route path="/guide" element={<GuidePage />} />
                <Route path="/import" element={<ImportPage />} />
                <Route path="/mypage" element={<MyPage />} />
                <Route path="/mypage/diff" element={<LatestDiffPage />} />
                <Route path="/mypage/history" element={<HistoryPage />} />
                <Route path="/users" element={<UsersListPage />} />
                <Route path="/users/:username" element={<UserProfilePage />} />
                <Route path="/users/:username/diff" element={<LatestDiffPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Routes>
            </main>
            <Footer />
          </div>
        </BrowserRouter>
      </AuthProvider>
    </SiteAccessGate>
  );
}
