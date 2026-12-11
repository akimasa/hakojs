import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { I18nProvider, useI18n } from "./i18n/I18nContext";
import { HomePage } from "./pages/HomePage";

const AnalyzerPage = lazy(() =>
  import("./pages/AnalyzerPage").then((m) => ({ default: m.AnalyzerPage })),
);
const CampPage = lazy(() =>
  import("./pages/CampPage").then((m) => ({ default: m.CampPage })),
);
const ExchangePage = lazy(() =>
  import("./pages/ExchangePage").then((m) => ({ default: m.ExchangePage })),
);
const HelpPage = lazy(() =>
  import("./pages/HelpPage").then((m) => ({ default: m.HelpPage })),
);
const HistoryPage = lazy(() =>
  import("./pages/HistoryPage").then((m) => ({ default: m.HistoryPage })),
);
const IslandPage = lazy(() =>
  import("./pages/IslandPage").then((m) => ({ default: m.IslandPage })),
);
const LbbsListPage = lazy(() =>
  import("./pages/LbbsListPage").then((m) => ({ default: m.LbbsListPage })),
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const MaintenancePage = lazy(() =>
  import("./pages/MaintenancePage").then((m) => ({
    default: m.MaintenancePage,
  })),
);
const MonstersPage = lazy(() =>
  import("./pages/MonstersPage").then((m) => ({ default: m.MonstersPage })),
);
const NewIslandPage = lazy(() =>
  import("./pages/NewIslandPage").then((m) => ({ default: m.NewIslandPage })),
);
const OceanPage = lazy(() =>
  import("./pages/OceanPage").then((m) => ({ default: m.OceanPage })),
);
const ProfilesPage = lazy(() =>
  import("./pages/ProfilesPage").then((m) => ({ default: m.ProfilesPage })),
);
const RankingPage = lazy(() =>
  import("./pages/RankingPage").then((m) => ({ default: m.RankingPage })),
);
const RulesPage = lazy(() =>
  import("./pages/RulesPage").then((m) => ({ default: m.RulesPage })),
);
const SpacePage = lazy(() =>
  import("./pages/SpacePage").then((m) => ({ default: m.SpacePage })),
);

function RouteLoadingFallback() {
  const { locale } = useI18n();
  return <div className="p-2 text-sm">{locale.ui.loading}</div>;
}

export function App() {
  return (
    <I18nProvider>
      <BrowserRouter>
        <Layout>
          <Suspense fallback={<RouteLoadingFallback />}>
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
          </Suspense>
        </Layout>
      </BrowserRouter>
    </I18nProvider>
  );
}
