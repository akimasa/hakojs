import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { I18nProvider, useI18n } from "./i18n/I18nContext";
import {
  type RouteLoader,
  scheduleBackgroundPrefetch,
} from "./lib/prefetchRoutes";
import { HomePage } from "./pages/HomePage";

const loadLoginPage = () => import("./pages/LoginPage");
const loadIslandPage = () => import("./pages/IslandPage");
const loadRankingPage = () => import("./pages/RankingPage");
const loadHistoryPage = () => import("./pages/HistoryPage");
const loadSpacePage = () => import("./pages/SpacePage");
const loadOceanPage = () => import("./pages/OceanPage");
const loadExchangePage = () => import("./pages/ExchangePage");
const loadMonstersPage = () => import("./pages/MonstersPage");
const loadCampPage = () => import("./pages/CampPage");
const loadProfilesPage = () => import("./pages/ProfilesPage");
const loadLbbsListPage = () => import("./pages/LbbsListPage");
const loadHelpPage = () => import("./pages/HelpPage");
const loadRulesPage = () => import("./pages/RulesPage");
const loadAnalyzerPage = () => import("./pages/AnalyzerPage");
const loadNewIslandPage = () => import("./pages/NewIslandPage");
const loadMaintenancePage = () => import("./pages/MaintenancePage");

const PRIORITY_ROUTE_LOADERS: readonly RouteLoader[] = [
  loadLoginPage,
  loadIslandPage,
];

const BACKGROUND_ROUTE_LOADERS: readonly RouteLoader[] = [
  loadRankingPage,
  loadHistoryPage,
  loadSpacePage,
  loadOceanPage,
  loadExchangePage,
  loadMonstersPage,
  loadCampPage,
  loadProfilesPage,
  loadLbbsListPage,
  loadHelpPage,
  loadRulesPage,
  loadAnalyzerPage,
  loadNewIslandPage,
  loadMaintenancePage,
];

const AnalyzerPage = lazy(() =>
  loadAnalyzerPage().then((m) => ({ default: m.AnalyzerPage })),
);
const CampPage = lazy(() =>
  loadCampPage().then((m) => ({ default: m.CampPage })),
);
const ExchangePage = lazy(() =>
  loadExchangePage().then((m) => ({ default: m.ExchangePage })),
);
const HelpPage = lazy(() =>
  loadHelpPage().then((m) => ({ default: m.HelpPage })),
);
const HistoryPage = lazy(() =>
  loadHistoryPage().then((m) => ({ default: m.HistoryPage })),
);
const IslandPage = lazy(() =>
  loadIslandPage().then((m) => ({ default: m.IslandPage })),
);
const LbbsListPage = lazy(() =>
  loadLbbsListPage().then((m) => ({ default: m.LbbsListPage })),
);
const LoginPage = lazy(() =>
  loadLoginPage().then((m) => ({ default: m.LoginPage })),
);
const MaintenancePage = lazy(() =>
  loadMaintenancePage().then((m) => ({ default: m.MaintenancePage })),
);
const MonstersPage = lazy(() =>
  loadMonstersPage().then((m) => ({ default: m.MonstersPage })),
);
const NewIslandPage = lazy(() =>
  loadNewIslandPage().then((m) => ({ default: m.NewIslandPage })),
);
const OceanPage = lazy(() =>
  loadOceanPage().then((m) => ({ default: m.OceanPage })),
);
const ProfilesPage = lazy(() =>
  loadProfilesPage().then((m) => ({ default: m.ProfilesPage })),
);
const RankingPage = lazy(() =>
  loadRankingPage().then((m) => ({ default: m.RankingPage })),
);
const RulesPage = lazy(() =>
  loadRulesPage().then((m) => ({ default: m.RulesPage })),
);
const SpacePage = lazy(() =>
  loadSpacePage().then((m) => ({ default: m.SpacePage })),
);

function RouteLoadingFallback() {
  const { locale } = useI18n();
  return <div className="p-2 text-sm">{locale.ui.loading}</div>;
}

export function App() {
  useEffect(() => {
    return scheduleBackgroundPrefetch(BACKGROUND_ROUTE_LOADERS, {
      priorityLoaders: PRIORITY_ROUTE_LOADERS,
    });
  }, []);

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
