"""Runtime configuration (env-driven). Runtime models are Vertex AI Gemini; build-time agents live elsewhere."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="VSI_", env_file=".env", extra="ignore")

    gcp_project: str = "v-si-516005"
    gcp_location: str = "us-central1"
    gemini_model: str = "gemini-2.5-flash"  # pinned per phase; see docs/architecture
    report_recipient: str = "amandeepsinghs@google.com"
    persona_manifest: Path = REPO_ROOT / "persona_system" / "data" / "vsi_runtime_manifest.json"
    knowledge_dir: Path = REPO_ROOT / "knowledge"
    # Stage A seed placeholders (legacy prototype KB). Replaced by knowledge/ outputs in Stage B.
    seed_kb: Path = REPO_ROOT / "app" / "synthetic_kb" / "vedanta_knowledge_base.json"
    # Front end served at /: "vi" = merged new front end (apps/vi, build.md §V) · "classic" = previous front end (apps/web)
    ui: str = "vi"

    @property
    def web_dist(self) -> Path:
        return REPO_ROOT / "apps" / ("web" if self.ui == "classic" else "vi") / "dist"


settings = Settings()
