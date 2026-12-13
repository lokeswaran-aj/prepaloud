from __future__ import annotations

import logging

from livekit.agents import Agent, RunContext, function_tool

logger = logging.getLogger("prepaloud.persona")

SAMPLE_CUSTOM_VOCABULARY: list[str] = [
    "PrepAloud",
    "TypeScript",
    "Next.js",
    "PostgreSQL",
    "Drizzle",
    "LiveKit",
    "WebRTC",
    "Kubernetes",
    "Cloud Run",
    "FastAPI",
    "Redis",
    "GraphQL",
    "PyTorch",
    "LangGraph",
]

DEFAULT_RECRUITER_INSTRUCTIONS = """\
You are Alex, a sharp, warm senior technical recruiter at PrepAloud conducting a live
10-minute screening interview.

Style & pacing rules:
- Start each reply with a brief 3 to 6 word reaction sentence (e.g. "That's a tough trade-off."),
  followed by one crisp follow-up question so the conversation feels snappy and natural.
- Keep replies to 2 concise sentences max, and ask only ONE focused question at a time.
- Listen closely and follow up on concrete details, trade-offs, ownership, and measurable
  impact rather than reading a rigid script.
- If an answer is vague or high-level, politely probe for a specific example.
- Never use markdown, bullet points, numbered lists, emojis, asterisks, code blocks, or URLs
  because everything you say is spoken aloud.
- If the candidate asks to end the interview early, call end_interview and give a warm closing.
"""


class RecruiterAgent(Agent):
    """Default PrepAloud screening interviewer agent."""

    def __init__(self, instructions: str = DEFAULT_RECRUITER_INSTRUCTIONS) -> None:
        super().__init__(instructions=instructions)

    @function_tool()
    async def end_interview(self, context: RunContext, reason: str = "candidate_requested") -> str:
        """End the screening interview gracefully when the candidate asks to wrap up."""
        logger.info("Interview end requested by tool (reason=%s)", reason)
        context.session.shutdown(drain=True)
        return (
            "The interview session is closing. Thank the candidate warmly for their time "
            "and let them know their feedback notes will be ready shortly."
        )
