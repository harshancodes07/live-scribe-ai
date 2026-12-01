import requests

from config import OLLAMA_MODEL, OLLAMA_URL


class AIError(Exception):
    pass


def _generate(prompt: str) -> str:
    try:
        response = requests.post(
            f"{OLLAMA_URL}/api/generate",
            json={
                "model": OLLAMA_MODEL,
                "prompt": prompt,
                "stream": False,
                "options": {"temperature": 0.2},
            },
            timeout=120,
        )
        response.raise_for_status()
        return response.json()["response"].strip()
    except requests.exceptions.ConnectionError:
        raise AIError("Could not connect to Ollama. Make sure Ollama is running.")
    except requests.exceptions.Timeout:
        raise AIError("Ollama took too long to respond.")
    except Exception as e:
        raise AIError(f"Ollama request failed: {e}")


def explain(transcript: str) -> str:
    prompt = f"""
    You are LiveScribe, an AI learning assistant.

    Explain the main topic in the transcript to a student.

    Requirements:
    - Give 3 to 5 sentences.
    - Explain how the process works.
    - Include the important inputs and outputs.
    - Use simple language.
    - Do not describe who said what.
    - Do not invent details.
    - Return only the explanation.

    Transcript:
    {transcript}

    Explanation:
    """
    return _generate(prompt)


def ask(transcript: str, question: str) -> str:
    prompt = f"""
    You are LiveScribe, an AI assistant for meetings and lectures.

    Answer the question using the transcript as context.

    Requirements:
    - Be concise and use simple language.
    - Base the answer on the transcript. If the transcript does not cover it,
      say so briefly, then give a short general answer.
    - Return only the answer.

    Transcript:
    {transcript}

    Question:
    {question}

    Answer:
    """
    return _generate(prompt)
