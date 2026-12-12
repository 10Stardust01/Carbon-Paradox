import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { OperationsProvider } from "./context/OperationsContext";
import AnalyticsPage from "./pages/AnalyticsPage";
import DecisionInspectorPage from "./pages/DecisionInspectorPage";
import GridIntelligencePage from "./pages/GridIntelligencePage";
import LinkedWorkspace from "./pages/LinkedWorkspace";
import SchedulingStudioPage from "./pages/SchedulingStudioPage";
import WorkerFleetPage from "./pages/WorkerFleetPage";
import WorkloadsPage from "./pages/WorkloadsPage";

export default function App() {
  return (
    <OperationsProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/dashboard" element={<LinkedWorkspace />} />
          <Route path="/workloads" element={<WorkloadsPage />} />
          <Route path="/grid" element={<GridIntelligencePage />} />
          <Route path="/workers" element={<WorkerFleetPage />} />
          <Route path="/scheduling" element={<SchedulingStudioPage />} />
          <Route path="/decisions" element={<DecisionInspectorPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </OperationsProvider>
  );
}
