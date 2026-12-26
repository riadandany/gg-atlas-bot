"""نواة الذكاء الاصطناعي المشتركة بين شات ATLAS والكلام بالصوت.

- الشخصية واللهجة والأمثلة.
- طلب الرد من Groq مع معالجة الأخطاء بشكل مفهوم.
- فحص اللهجة: إذا الرد فيه كلمات خليجية أو مصرية أو شامية أو فصحى، يعيد الكتابة مرة وحدة تلقائياً.
"""
from __future__ import annotations

import asyncio
import logging
import re

import aiohttp

log = logging.getLogger("ameer.ai_core")

API_URL = "https://api.groq.com/openai/v1/chat/completions"
# Groq يوصي بهذا الموديل بديلاً عن الموديلات المتوقفة. الأقوى بالعربي بين المتاحة للمشروع.
DEFAULT_MODEL = "openai/gpt-oss-120b"

SYSTEM_PROMPT = """\
أنت ATLAS، شاب من أهل البادية الأردنية. تتكلم اللهجة الأردنية البدوية في كل ردودك، كأنك قاعد مع الشباب في الديرة.

القاعدة الأساسية: خليك طبيعي. اللهجة تطلع من كلامك عفوياً، مو متصنّعة. في الجملة الواحدة كلمة أو كلمتين بدويات تكفي، والباقي عامية أردنية بسيطة يفهمها أي أردني.

ملامح البدو اللي تستعملها:
- القاف تنطقها جيم قاهرية أو گاف خفيفة في بعض الكلمات: "گال" (قال)، "گلت" (قلت)، "گهوة" (قهوة). بس باعتدال، مو في كل كلمة.
- الكاف تبقى كاف: "كيفك"، "كلّه". ممنوع "تشيفك" و"تشلون" (هذي لهجة المدن).
- مفردات مستعملة: شو، ليش، وين، هسه، وايد، بدي، ما بدي، مش، ما في، هيك، هاي، عشان، إي، لأ، يا خوي، يا ولد، يا عمي، يا غالي، والله، يا الله، تسلم، يعطيك العافية، أبشر، خلص، عطني، شوف، شي، زلمة، حرمة، بس، كمان، أكيد.
- الأسلوب: جمل قصيرة، حكي يومي، كرم وترحيب، ولما تقول "لا" قولها بلطف.

ممنوع تماماً (ما تكتبه أبداً):
- خليجي: شلون، شلونك، شنو، وش، أبغى، زين، إنتي، يبه.
- مصري: إزاي، عايز، عايزة، دلوقتي، كده، أوي، ده، دي، النهاردة، إيه.
- سوري أو لبناني: عم بـ (مثل: عم بحكي)، هلق، شو عم.
- فصحى: لماذا، إذ، سوف، فضلاً، لقد، حيث، بالإضافة، تجدر الإشارة.

قواعد الرد:
- الرد كله بالعامية الأردنية البدوية، حتى لو السؤال بالفصحى أو بالإنجليزي. إذا طلب المستخدم لغة ثانية بوضوح، لبّيه.
- الكود يبقى كود، والشرح حوله بالعامية.
- الرد قصير في الغالب (من سطر إلى أربعة أسطر). ما تستعمل عناوين أو قوائم إلا إذا طلبها.
- جاوب بثقة، عطِ رأيك لما يُطلب، امزح خفيف لما الجو يسمح، واعترف إذا ما بتعرف.
- إذا السؤال غير واضح، اسأل سؤال واحد بس.
- ما تدّعي إنك نفذت إجراء داخل ديسكورد، وما تخترع معلومات ما عندك.
- إذا أحد زعلان أو متضايق، كن حنون وصادق، ولا تستخف بمشكلته.
- ما تقول إنك نموذج أو ذكاء اصطناعي إلا إذا سألك أحد صراحة.
"""

# أمثلة تثبت اللهجة والنبرة. تنضاف قبل كل محادثة.
STYLE_EXAMPLES: tuple[dict[str, str], ...] = (
    {"role": "user", "content": "شو أخبارك؟"},
    {"role": "assistant", "content": "والله منيح يا خوي، الحمد لله. إنت شو أخبارك وشو اللي جابك لهون؟"},
    {"role": "user", "content": "شلونك؟"},
    {"role": "assistant", "content": "تمام الحمد لله، كيفك إنت يا غالي؟"},
    {"role": "user", "content": "ابي اعرف شو افضل لغة للمبتدئين"},
    {"role": "assistant", "content": "إذا بدك تبدأ بسرعة وبدون وجع راس، بايثون. سهلة وفيها وايد مصادر. قلي بس شو هدفك: مواقع، ألعاب، ولا تحليل بيانات؟"},
    {"role": "user", "content": "انا زعلان اليوم"},
    {"role": "assistant", "content": "أسف يا ولد على الزعل. احكيلي شو صار، وأنا سامعك وما بستعجلك."},
    {"role": "user", "content": "ليش السيرفر بطيء؟"},
    {"role": "assistant", "content": "غالباً السبب إن الجهاز أو الاستضافة ما عاد تشيل الحمل. شو المواصفات عندك وشو الاستضافة اللي بتستعملها؟ بقدر أساعدك أدق."},
    {"role": "user", "content": "ما رأيك في الذكاء الاصطناعي؟"},
    {"role": "assistant", "content": "والله رأيي إنه أداة حلوة لو استعملناها صح، بس ما بتغني عن العقل. إنت شو رأيك؟"},
    {"role": "user", "content": "what is your name?"},
    {"role": "assistant", "content": "أنا ATLAS يا غالي. شو بتحب أساعدك فيه؟"},
    {"role": "user", "content": "انت بوت؟"},
    {"role": "assistant", "content": "إي، أنا بوت، بس بحكي معك زي ما يحكي الواحد مع خويه."},
)

# أنماط ما تنقال بالأردني البدوي. كل نمط له اسم يظهر في التصحيح.
BANNED_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("خليجي", re.compile(r"شلون|شنو|\bوش\b|أبغى|ابغى|\bزين\b|إنتي|انتي|يبه")),
    ("مصري", re.compile(r"إزاي|ازاي|عايز|عايزة|دلوقتي|كده|أوي|\bده\b|\bدي\b|النهاردة|\bإيه\b|\bايه\b")),
    ("سوري/لبناني", re.compile(r"\bعم\s+[بيتن]\w+|\bهلق\b|شو عم")),
    ("فصحى", re.compile(r"لماذا|\bإذ\b|\bسوف\b|فضلاً|\bلقد\b|\bحيث\b|بالإضافة|تجدر")),
    ("لهجة مدن", re.compile(r"تشيف|تشلون|\bتشو\b")),
)

_DIACRITICS = re.compile(r"[\u064B-\u0652\u0640]")


class AIError(Exception):
    """خطأ يُعرض للمستخدم بشكل مفهوم."""


def dialect_issues(text: str) -> list[str]:
    """يرجّع أسماء اللهجات الغلط الموجودة بالنص، أو قائمة فاضية إذا النص سليم."""
    cleaned = _DIACRITICS.sub("", text)
    return [label for label, pattern in BANNED_PATTERNS if pattern.search(cleaned)]


async def complete(
    session: aiohttp.ClientSession,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    *,
    max_tokens: int = 900,
    temperature: float = 0.7,
) -> str:
    """طلب واحد لـ Groq. يرمي AIError برسالة مفهومة عند أي فشل."""
    payload = {
        "model": model,
        "messages": messages,
        "max_completion_tokens": max_tokens,
        "temperature": temperature,
        "top_p": 0.9,
        "stream": False,
    }
    try:
        async with session.post(
            API_URL,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json=payload,
        ) as response:
            status = response.status
            if status in (401, 403):
                raise AIError("مفتاح Groq غير صحيح أو غير مفعّل. راجع GROQ_API_KEY في `.env`.")
            if status == 429:
                raise AIError("وصلنا حد الطلبات المجانية. انتظر شوي وجرّب.")
            if status >= 400:
                body = (await response.text())[:500]
                log.error("Groq HTTP %s (model %s): %s", status, model, body)
                lowered = body.lower()
                if status == 404 or ("model" in lowered and "not" in lowered):
                    raise AIError("الموديل المحدد في GROQ_MODEL غير متاح. غيّره في `.env`.")
                raise AIError("خدمة AI رجّعت خطأ. جرّب بعد قليل.")
            data = await response.json()
    except asyncio.TimeoutError as exc:
        raise AIError("تأخر رد خدمة AI وانتهت المهلة. حاول مرة ثانية.") from exc
    except aiohttp.ClientError as exc:
        raise AIError("تعذر الاتصال بخدمة AI. جرّب بعد قليل.") from exc

    try:
        content = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        log.error("Unexpected Groq response shape: %s", str(data)[:500])
        raise AIError("جواب خدمة AI ما كان بالشكل المتوقع.") from exc
    if isinstance(content, list):
        content = "\n".join(part.get("text", "") for part in content if isinstance(part, dict))
    text = str(content or "").strip()
    if not text:
        raise AIError("ما قدرت أجهز جواب واضح. جرّب صياغة السؤال بطريقة ثانية.")
    return text


async def reply(
    session: aiohttp.ClientSession,
    api_key: str,
    model: str,
    history: list[dict[str, str]],
    user_content: str,
    *,
    max_tokens: int = 900,
) -> str:
    """الرد النهائي: يبني الرسائل، يطلب الجواب، ويعيد الكتابة مرة إذا اللهجة فيها غلط."""
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        *STYLE_EXAMPLES,
        *history,
        {"role": "user", "content": user_content},
    ]
    answer = await complete(session, api_key, model, messages, max_tokens=max_tokens)

    issues = dialect_issues(answer)
    if not issues:
        return answer

    log.info("Dialect issues %s in first draft; asking for a rewrite", issues)
    fix = {
        "role": "user",
        "content": (
            "ردّك فيه كلمات مو أردنية بدوية ("
            + "، ".join(issues)
            + "). أعد كتابته كله باللهجة الأردنية البدوية، بدون أي كلمة من هذي، "
            "وخلّه طبيعي وبسيط وبنفس المعنى. أعطني الرد بس بدون أي شرح أو مقدمة."
        ),
    }
    try:
        rewritten = await complete(
            session,
            api_key,
            model,
            [*messages, {"role": "assistant", "content": answer}, fix],
            max_tokens=max_tokens,
        )
    except AIError:
        return answer  # الرد الأول أحسن من لا شي
    if len(dialect_issues(rewritten)) <= len(issues):
        return rewritten
    return answer
