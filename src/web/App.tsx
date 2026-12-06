import { BrowserRouter, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { I18nProvider } from "./i18n/I18nContext";
import { HomePage } from "./pages/HomePage";
import { IslandPage } from "./pages/IslandPage";
import { LoginPage } from "./pages/LoginPage";
import { MaintenancePage } from "./pages/MaintenancePage";
import { MonstersPage } from "./pages/MonstersPage";
import { NewIslandPage } from "./pages/NewIslandPage";
import { OceanPage } from "./pages/OceanPage";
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
            <Route path="/maintenance" element={<MaintenancePage />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </I18nProvider>
  );
}
