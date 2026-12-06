import { BrowserRouter, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { I18nProvider } from "./i18n/I18nContext";
import { AnalyzerPage } from "./pages/AnalyzerPage";
import { CampPage } from "./pages/CampPage";
import { ExchangePage } from "./pages/ExchangePage";
import { HelpPage } from "./pages/HelpPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";
import { IslandPage } from "./pages/IslandPage";
import { LbbsListPage } from "./pages/LbbsListPage";
import { LoginPage } from "./pages/LoginPage";
import { MaintenancePage } from "./pages/MaintenancePage";
import { MonstersPage } from "./pages/MonstersPage";
import { NewIslandPage } from "./pages/NewIslandPage";
import { OceanPage } from "./pages/OceanPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { RankingPage } from "./pages/RankingPage";
import { RulesPage } from "./pages/RulesPage";
import { SpacePage } from "./pages/SpacePage";

export function App() {
  return (
    <I18nProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/island/new" element={<NewIslandPage />} />
            <Route path="/island/:id" element={<IslandPage />} />
            <Route path="/ocean" element={<OceanPage />} />
            <Route path="/space" element={<SpacePage />} />
            <Route path="/monsters" element={<MonstersPage />} />
            <Route path="/exchange" element={<ExchangePage />} />
            <Route path="/camp" element={<CampPage />} />
            <Route path="/ranking" element={<RankingPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/profiles" element={<ProfilesPage />} />
            <Route path="/lbbs" element={<LbbsListPage />} />
            <Route path="/analyzer" element={<AnalyzerPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/rules" element={<RulesPage />} />
            <Route path="/maintenance" element={<MaintenancePage />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </I18nProvider>
  );
}
