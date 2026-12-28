// Settings the dashboard shows. The bot has the same list in bot/settings_schema.json (a test keeps them equal).
export type Field = { key: string; label: string; type: "channel" | "voice" | "category" | "role" | "toggle" | "number" | "select" | "textarea" | "list" | "replies"; hint?: string; min?: number; max?: number; default?: unknown; vars?: boolean; options?: string[][] };
export type Card = { title: string; fields: Field[]; toggle?: Field; note?: string };
export type Section = { id: string; label: string; group: string; icon: string; desc: string; cards: Card[] };
export const BOT_SETTINGS: { version: number; sections: Section[] } = {
 "version": 3,
 "sections": [
  {
   "id": "welcome",
   "label": "الترحيب والمغادرة",
   "group": "المجتمع",
   "icon": "handshake",
   "desc": "رسائل الدخول والخروج وبطاقة الترحيب والرتبة التلقائية.",
   "cards": [
    {
     "title": "الترحيب",
     "fields": [
      {
       "key": "welcome_channel",
       "label": "قناة الترحيب",
       "type": "channel",
       "hint": "اتركها فارغة لإيقاف الترحيب"
      },
      {
       "key": "welcome_text",
       "label": "رسالة الترحيب",
       "type": "textarea",
       "max": 1500,
       "vars": true
      },
      {
       "key": "welcome_image",
       "label": "بطاقة ترحيب بالصورة",
       "type": "toggle",
       "default": true
      }
     ]
    },
    {
     "title": "المغادرة",
     "fields": [
      {
       "key": "goodbye_channel",
       "label": "قناة المغادرة",
       "type": "channel"
      },
      {
       "key": "goodbye_text",
       "label": "رسالة المغادرة",
       "type": "textarea",
       "max": 1500,
       "vars": true
      }
     ]
    },
    {
     "title": "رتب تلقائية",
     "fields": [
      {
       "key": "autorole_id",
       "label": "رتبة للأعضاء الجدد",
       "type": "role"
      },
      {
       "key": "bot_autorole_id",
       "label": "رتبة للبوتات الجديدة",
       "type": "role"
      }
     ]
    },
    {
     "title": "الترحيب في الخاص",
     "fields": [
      {
       "key": "dm_welcome",
       "label": "إرسال رسالة خاصة للعضو الجديد",
       "type": "toggle"
      },
      {
       "key": "dm_welcome_text",
       "label": "نص الرسالة",
       "type": "textarea",
       "max": 1500,
       "vars": true
      },
      {
       "key": "dm_welcome_image",
       "label": "إرفاق بطاقة الترحيب",
       "type": "toggle"
      },
      {
       "key": "dm_welcome_button",
       "label": "نص الزر",
       "type": "textarea",
       "max": 80
      },
      {
       "key": "dm_welcome_link",
       "label": "رابط الزر (https)",
       "type": "textarea",
       "max": 500
      }
     ]
    }
   ]
  },
  {
   "id": "levels",
   "label": "المستويات والمواسم",
   "group": "المجتمع",
   "icon": "trophy",
   "desc": "إعلان الترقية وقناة الستريك والمواسم الشهرية.",
   "cards": [
    {
     "title": "المستويات",
     "fields": [
      {
       "key": "level_up_channel",
       "label": "قناة إعلان الترقية",
       "type": "channel",
       "hint": "فارغة = نفس قناة العضو"
      }
     ]
    },
    {
     "title": "الستريك",
     "fields": [
      {
       "key": "streak_channel",
       "label": "قناة الستريك",
       "type": "channel"
      }
     ]
    },
    {
     "title": "الموسم الشهري",
     "fields": [
      {
       "key": "season_channel",
       "label": "قناة إعلان الفائزين",
       "type": "channel"
      },
      {
       "key": "season_prize",
       "label": "الجائزة (عملات)",
       "type": "number",
       "min": 0,
       "max": 1000000,
       "default": 5000
      }
     ],
     "toggle": {
      "key": "season_enabled",
      "label": "تفعيل",
      "type": "toggle",
      "default": false
     }
    }
   ]
  },
  {
   "id": "responses",
   "label": "الردود والاقتراحات",
   "group": "المجتمع",
   "icon": "comments",
   "desc": "ردود تلقائية على كلمات، وقنوات الاقتراحات والشكاوى.",
   "cards": [
    {
     "title": "الردود التلقائية",
     "fields": [
      {
       "key": "autoreplies",
       "label": "القواعد",
       "type": "replies",
       "max": 50
      }
     ]
    },
    {
     "title": "الاقتراحات والشكاوى",
     "fields": [
      {
       "key": "suggest_channel",
       "label": "قناة الاقتراحات",
       "type": "channel"
      },
      {
       "key": "complaint_channel",
       "label": "قناة الشكاوى (اجعلها خاصة بالإدارة)",
       "type": "channel"
      }
     ]
    }
   ]
  },
  {
   "id": "extras",
   "label": "إضافات المجتمع",
   "group": "المجتمع",
   "icon": "gift",
   "desc": "أعياد الميلاد ولوحة النجوم والعدّاد والرومات المؤقتة.",
   "cards": [
    {
     "title": "أعياد الميلاد",
     "fields": [
      {
       "key": "birthday_channel",
       "label": "قناة التهنئة",
       "type": "channel"
      },
      {
       "key": "birthday_role",
       "label": "رتبة يوم الميلاد",
       "type": "role"
      }
     ]
    },
    {
     "title": "لوحة النجوم",
     "fields": [
      {
       "key": "starboard_channel",
       "label": "قناة لوحة النجوم",
       "type": "channel"
      },
      {
       "key": "starboard_threshold",
       "label": "عدد النجوم المطلوب",
       "type": "number",
       "min": 1,
       "max": 50,
       "default": 3
      }
     ]
    },
    {
     "title": "عدّاد الأعضاء",
     "fields": [
      {
       "key": "member_counter_channel",
       "label": "الروم الصوتي للعدّاد",
       "type": "voice"
      }
     ]
    },
    {
     "title": "الرومات المؤقتة",
     "fields": [
      {
       "key": "tempvoice_hub_id",
       "label": "روم «أنشئ رومك»",
       "type": "voice"
      },
      {
       "key": "tempvoice_category_id",
       "label": "تصنيف الرومات الجديدة",
       "type": "category"
      }
     ]
    },
    {
     "title": "الصوت والراديو",
     "fields": [
      {
       "key": "tts_voice",
       "label": "صوت القراءة",
       "type": "select",
       "options": [
        [
         "fahad",
         "فهد"
        ],
        [
         "sultan",
         "سلطان"
        ],
        [
         "abdullah",
         "عبدالله"
        ],
        [
         "lulwa",
         "لولوة"
        ],
        [
         "noura",
         "نورة"
        ],
        [
         "aisha",
         "عائشة"
        ]
       ],
       "default": "fahad"
      },
      {
       "key": "tts_autoread",
       "label": "قراءة شات الروم الصوتي",
       "type": "toggle",
       "hint": "يقرأ البوت ما يُكتب وهو داخل الروم"
      },
      {
       "key": "voice_greet_text",
       "label": "ترحيب منطوق (اختياري)",
       "type": "textarea",
       "max": 180,
       "vars": false,
       "hint": "{user} = اسم العضو. فارغ = ملف الصوت الحالي"
      },
      {
       "key": "radio_stations",
       "label": "محطات الراديو",
       "type": "textarea",
       "max": 1500,
       "hint": "سطر لكل محطة: الاسم | رابط البث"
      },
      {
       "key": "radio_channel",
       "label": "روم الراديو",
       "type": "voice"
      },
      {
       "key": "radio_247",
       "label": "راديو 24 ساعة",
       "type": "toggle"
      }
     ]
    }
   ]
  },
  {
   "id": "moderation",
   "label": "الحماية",
   "group": "الحراسة",
   "icon": "shield",
   "desc": "منع الروابط والسبام والاندفاع والتخريب.",
   "cards": [
    {
     "title": "منع الروابط",
     "fields": [
      {
       "key": "allowed_domains",
       "label": "نطاقات مسموحة (واحد في كل سطر)",
       "type": "list",
       "max": 50
      }
     ],
     "toggle": {
      "key": "anti_link",
      "label": "تفعيل",
      "type": "toggle",
      "default": false
     }
    },
    {
     "title": "منع السبام",
     "fields": [
      {
       "key": "spam_threshold",
       "label": "عدد الرسائل",
       "type": "number",
       "min": 3,
       "max": 15,
       "default": 6
      },
      {
       "key": "spam_window",
       "label": "خلال (ثانية)",
       "type": "number",
       "min": 3,
       "max": 30,
       "default": 7
      },
      {
       "key": "spam_timeout_seconds",
       "label": "مدة الإسكات (ثانية)",
       "type": "number",
       "min": 10,
       "max": 3600,
       "default": 60
      }
     ],
     "toggle": {
      "key": "anti_spam",
      "label": "تفعيل",
      "type": "toggle",
      "default": false
     }
    },
    {
     "title": "Anti-Raid",
     "fields": [
      {
       "key": "raid_threshold",
       "label": "عدد المنضمين",
       "type": "number",
       "min": 3,
       "max": 30,
       "default": 8
      },
      {
       "key": "raid_window",
       "label": "خلال (ثانية)",
       "type": "number",
       "min": 5,
       "max": 120,
       "default": 15
      },
      {
       "key": "new_account_days",
       "label": "عمر الحساب الحديث (يوم)",
       "type": "number",
       "min": 0,
       "max": 90,
       "default": 3
      },
      {
       "key": "raid_mode",
       "label": "الإجراء",
       "type": "select",
       "default": "notify",
       "options": [
        [
         "notify",
         "تنبيه الإدارة"
        ],
        [
         "kick_new",
         "طرد الحسابات الحديثة"
        ]
       ]
      }
     ],
     "toggle": {
      "key": "anti_raid",
      "label": "تفعيل",
      "type": "toggle",
      "default": false
     }
    },
    {
     "title": "Anti-Nuke",
     "fields": [
      {
       "key": "nuke_threshold",
       "label": "عدد العمليات",
       "type": "number",
       "min": 2,
       "max": 10,
       "default": 3
      },
      {
       "key": "nuke_window",
       "label": "خلال (ثانية)",
       "type": "number",
       "min": 5,
       "max": 120,
       "default": 20
      },
      {
       "key": "nuke_timeout_minutes",
       "label": "مدة المهلة (دقيقة)",
       "type": "number",
       "min": 1,
       "max": 10080,
       "default": 60
      },
      {
       "key": "nuke_mode",
       "label": "الإجراء",
       "type": "select",
       "default": "timeout",
       "options": [
        [
         "timeout",
         "مهلة"
        ],
        [
         "kick",
         "طرد"
        ]
       ]
      }
     ],
     "toggle": {
      "key": "anti_nuke",
      "label": "تفعيل",
      "type": "toggle",
      "default": false
     }
    }
   ]
  },
  {
   "id": "verification",
   "label": "التحقق",
   "group": "الحراسة",
   "icon": "circle_check",
   "desc": "رتبة التحقق وقناة لوحته.",
   "cards": [
    {
     "title": "إعداد التحقق",
     "fields": [
      {
       "key": "verified_role_id",
       "label": "رتبة العضو المتحقق",
       "type": "role"
      },
      {
       "key": "verification_panel_channel",
       "label": "قناة لوحة التحقق",
       "type": "channel"
      }
     ],
     "note": "تشغيل قفل التحقق يغيّر صلاحيات كل القنوات، لذلك يبقى بأمر ‎/verify داخل Discord. ولا يمكن تغيير الرتبة والقفل مفعّل."
    }
   ]
  },
  {
   "id": "jail",
   "label": "السجن وغرفة الانتظار",
   "group": "الحراسة",
   "icon": "lock",
   "desc": "إعدادات السجن والسجن التلقائي وصوت غرفة الانتظار.",
   "cards": [
    {
     "title": "السجن",
     "fields": [
      {
       "key": "prison_role",
       "label": "رتبة السجين",
       "type": "role"
      },
      {
       "key": "prison_channel",
       "label": "روم الانتظار",
       "type": "voice"
      },
      {
       "key": "prison_appeal_channel",
       "label": "قناة التظلم",
       "type": "channel"
      }
     ],
     "note": "شغّل ‎/prison setup مرة أولاً حتى تُضبط صلاحيات الرتبة."
    },
    {
     "title": "سجن تلقائي بعد التحذيرات",
     "fields": [
      {
       "key": "warn_jail_threshold",
       "label": "عدد التحذيرات (0 = إيقاف)",
       "type": "number",
       "min": 0,
       "max": 20,
       "default": 3
      },
      {
       "key": "warn_jail_minutes",
       "label": "مدة السجن (دقيقة)",
       "type": "number",
       "min": 1,
       "max": 10080,
       "default": 60
      }
     ]
    },
    {
     "title": "غرفة الانتظار",
     "fields": [
      {
       "key": "waiting_room_enabled",
       "label": "بقاء البوت وتشغيل الترحيب الصوتي",
       "type": "toggle",
       "default": true
      }
     ]
    }
   ]
  },
  {
   "id": "assistant",
   "label": "المساعد الذكي",
   "group": "الحراسة",
   "icon": "robot",
   "desc": "القناة التي يرد فيها المساعد.",
   "cards": [
    {
     "title": "قناة المساعد",
     "fields": [
      {
       "key": "ai_channel_id",
       "label": "قناة المساعد الذكي",
       "type": "channel"
      }
     ],
     "note": "يحتاج مفتاح الذكاء الاصطناعي في استضافة البوت."
    }
   ]
  },
  {
   "id": "applications",
   "label": "تقديم الإدارة",
   "group": "الحراسة",
   "icon": "user_shield",
   "desc": "أين تصل طلبات التقديم.",
   "cards": [
    {
     "title": "المراجعة",
     "fields": [
      {
       "key": "application_review_channel",
       "label": "قناة استقبال الطلبات",
       "type": "channel"
      }
     ],
     "note": "لوحة التقديم تُنشر بأمر ‎/application داخل Discord."
    },
    {
     "title": "تقديم إدارة",
     "fields": [
      {
       "key": "app_title_staff",
       "label": "عنوان النموذج",
       "type": "textarea",
       "max": 45
      },
      {
       "key": "app_q_staff",
       "label": "الأسئلة (سؤال في كل سطر، حتى 5)",
       "type": "textarea",
       "max": 300,
       "hint": "فارغ = الأسئلة الأصلية"
      }
     ]
    },
    {
     "title": "تقديم فريق الدعم",
     "fields": [
      {
       "key": "app_title_support",
       "label": "عنوان النموذج",
       "type": "textarea",
       "max": 45
      },
      {
       "key": "app_q_support",
       "label": "الأسئلة (سؤال في كل سطر، حتى 5)",
       "type": "textarea",
       "max": 300,
       "hint": "فارغ = الأسئلة الأصلية"
      }
     ]
    },
    {
     "title": "طلب شراكة",
     "fields": [
      {
       "key": "app_title_partner",
       "label": "عنوان النموذج",
       "type": "textarea",
       "max": 45
      },
      {
       "key": "app_q_partner",
       "label": "الأسئلة (سؤال في كل سطر، حتى 5)",
       "type": "textarea",
       "max": 300,
       "hint": "فارغ = الأسئلة الأصلية"
      }
     ]
    },
    {
     "title": "تقديم صانع محتوى",
     "fields": [
      {
       "key": "app_title_creator",
       "label": "عنوان النموذج",
       "type": "textarea",
       "max": 45
      },
      {
       "key": "app_q_creator",
       "label": "الأسئلة (سؤال في كل سطر، حتى 5)",
       "type": "textarea",
       "max": 300,
       "hint": "فارغ = الأسئلة الأصلية"
      }
     ]
    },
    {
     "title": "تقديم مخصص 1",
     "fields": [
      {
       "key": "app_title_custom1",
       "label": "عنوان النموذج",
       "type": "textarea",
       "max": 45
      },
      {
       "key": "app_q_custom1",
       "label": "الأسئلة (سؤال في كل سطر، حتى 5)",
       "type": "textarea",
       "max": 300,
       "hint": "فارغ = الأسئلة الأصلية"
      }
     ]
    },
    {
     "title": "تقديم مخصص 2",
     "fields": [
      {
       "key": "app_title_custom2",
       "label": "عنوان النموذج",
       "type": "textarea",
       "max": 45
      },
      {
       "key": "app_q_custom2",
       "label": "الأسئلة (سؤال في كل سطر، حتى 5)",
       "type": "textarea",
       "max": 300,
       "hint": "فارغ = الأسئلة الأصلية"
      }
     ]
    }
   ]
  },
  {
   "id": "logs",
   "label": "السجلات",
   "group": "الحراسة",
   "icon": "terminal",
   "desc": "قناة سجلات الإدارة والحماية.",
   "cards": [
    {
     "title": "السجل",
     "fields": [
      {
       "key": "log_channel",
       "label": "قناة السجلات",
       "type": "channel"
      }
     ]
    },
    {
     "title": "سجل دخول عضو",
     "toggle": {
      "key": "logx_member_join",
      "label": "تفعيل سجل دخول عضو",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_member_join_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_member_join_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "57f287"
      }
     ]
    },
    {
     "title": "سجل خروج عضو",
     "toggle": {
      "key": "logx_member_leave",
      "label": "تفعيل سجل خروج عضو",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_member_leave_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_member_leave_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "ed4245"
      }
     ]
    },
    {
     "title": "سجل تغيير الاسم",
     "toggle": {
      "key": "logx_nickname",
      "label": "تفعيل سجل تغيير الاسم",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_nickname_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_nickname_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل رتب الأعضاء",
     "toggle": {
      "key": "logx_member_roles",
      "label": "تفعيل سجل رتب الأعضاء",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_member_roles_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_member_roles_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل حذف رسالة",
     "toggle": {
      "key": "logx_msg_delete",
      "label": "تفعيل سجل حذف رسالة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_msg_delete_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_msg_delete_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "ed4245"
      }
     ]
    },
    {
     "title": "سجل تعديل رسالة",
     "toggle": {
      "key": "logx_msg_edit",
      "label": "تفعيل سجل تعديل رسالة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_msg_edit_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_msg_edit_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل حذف جماعي",
     "toggle": {
      "key": "logx_msg_bulk",
      "label": "تفعيل سجل حذف جماعي",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_msg_bulk_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_msg_bulk_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "ed4245"
      }
     ]
    },
    {
     "title": "سجل الرومات الصوتية",
     "toggle": {
      "key": "logx_voice",
      "label": "تفعيل سجل الرومات الصوتية",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_voice_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_voice_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل الحظر",
     "toggle": {
      "key": "logx_ban",
      "label": "تفعيل سجل الحظر",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_ban_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_ban_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "ed4245"
      }
     ]
    },
    {
     "title": "سجل فك الحظر",
     "toggle": {
      "key": "logx_unban",
      "label": "تفعيل سجل فك الحظر",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_unban_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_unban_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "57f287"
      }
     ]
    },
    {
     "title": "سجل الطرد",
     "toggle": {
      "key": "logx_kick",
      "label": "تفعيل سجل الطرد",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_kick_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_kick_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "ed4245"
      }
     ]
    },
    {
     "title": "سجل الإسكات",
     "toggle": {
      "key": "logx_timeout",
      "label": "تفعيل سجل الإسكات",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_timeout_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_timeout_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل إنشاء رتبة",
     "toggle": {
      "key": "logx_role_create",
      "label": "تفعيل سجل إنشاء رتبة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_role_create_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_role_create_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "57f287"
      }
     ]
    },
    {
     "title": "سجل حذف رتبة",
     "toggle": {
      "key": "logx_role_delete",
      "label": "تفعيل سجل حذف رتبة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_role_delete_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_role_delete_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "ed4245"
      }
     ]
    },
    {
     "title": "سجل تعديل رتبة",
     "toggle": {
      "key": "logx_role_update",
      "label": "تفعيل سجل تعديل رتبة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_role_update_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_role_update_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل إنشاء قناة",
     "toggle": {
      "key": "logx_channel_create",
      "label": "تفعيل سجل إنشاء قناة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_channel_create_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_channel_create_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "57f287"
      }
     ]
    },
    {
     "title": "سجل حذف قناة",
     "toggle": {
      "key": "logx_channel_delete",
      "label": "تفعيل سجل حذف قناة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_channel_delete_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_channel_delete_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "ed4245"
      }
     ]
    },
    {
     "title": "سجل تعديل قناة",
     "toggle": {
      "key": "logx_channel_update",
      "label": "تفعيل سجل تعديل قناة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_channel_update_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_channel_update_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل إعدادات السيرفر",
     "toggle": {
      "key": "logx_server_update",
      "label": "تفعيل سجل إعدادات السيرفر",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_server_update_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_server_update_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل الدعوات",
     "toggle": {
      "key": "logx_invites",
      "label": "تفعيل سجل الدعوات",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_invites_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_invites_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل الويبهوك",
     "toggle": {
      "key": "logx_webhooks",
      "label": "تفعيل سجل الويبهوك",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_webhooks_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_webhooks_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل الإيموجي والملصقات",
     "toggle": {
      "key": "logx_emojis",
      "label": "تفعيل سجل الإيموجي والملصقات",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_emojis_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_emojis_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل المواضيع",
     "toggle": {
      "key": "logx_threads",
      "label": "تفعيل سجل المواضيع",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_threads_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_threads_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل إضافة بوت",
     "toggle": {
      "key": "logx_bot_add",
      "label": "تفعيل سجل إضافة بوت",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_bot_add_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_bot_add_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل فتح تذكرة",
     "toggle": {
      "key": "logx_ticket_open",
      "label": "تفعيل سجل فتح تذكرة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_ticket_open_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_ticket_open_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "57f287"
      }
     ]
    },
    {
     "title": "سجل استلام تذكرة",
     "toggle": {
      "key": "logx_ticket_claim",
      "label": "تفعيل سجل استلام تذكرة",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_ticket_claim_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_ticket_claim_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    },
    {
     "title": "سجل إغلاق وإعادة فتح التذاكر",
     "toggle": {
      "key": "logx_ticket_close",
      "label": "تفعيل سجل إغلاق وإعادة فتح التذاكر",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "logx_ticket_close_channel",
       "label": "القناة (فارغ = قناة السجلات العامة)",
       "type": "channel"
      },
      {
       "key": "logx_ticket_close_color",
       "label": "اللون",
       "type": "select",
       "options": [
        [
         "d8b566",
         "ذهبي"
        ],
        [
         "57f287",
         "أخضر"
        ],
        [
         "ed4245",
         "أحمر"
        ],
        [
         "5865f2",
         "أزرق"
        ],
        [
         "faa61a",
         "برتقالي"
        ],
        [
         "9b59b6",
         "بنفسجي"
        ]
       ],
       "default": "d8b566"
      }
     ]
    }
   ]
  },
  {
   "id": "helper",
   "label": "المساعد والتجهيز",
   "group": "المجتمع",
   "icon": "robot",
   "desc": "تجهيز تلقائي ومساعد أوامر",
   "cards": [
    {
     "title": "المساعد",
     "note": "اكتب طلبك ثم احفظ. مثال: فعل التذاكر والسجلات",
     "fields": [
      {
       "key": "assistant_request",
       "label": "طلبك",
       "type": "textarea",
       "max": 300
      },
      {
       "key": "assistant_reply",
       "label": "رد المساعد",
       "type": "textarea",
       "max": 1000
      }
     ]
    },
    {
     "title": "تجهيز بضغطة",
     "note": "فعّل ثم احفظ، وينفذ البوت خلال دقيقة",
     "fields": [
      {
       "key": "do_welcome",
       "label": "جهّز الترحيب",
       "type": "toggle"
      },
      {
       "key": "do_logs",
       "label": "جهّز السجلات كاملة",
       "type": "toggle"
      },
      {
       "key": "do_tickets",
       "label": "جهّز التذاكر",
       "type": "toggle"
      },
      {
       "key": "do_protection",
       "label": "جهّز الحماية",
       "type": "toggle"
      },
      {
       "key": "do_azkar",
       "label": "جهّز الأذكار",
       "type": "toggle"
      },
      {
       "key": "do_levels",
       "label": "جهّز المستويات",
       "type": "toggle"
      },
      {
       "key": "do_suggest",
       "label": "جهّز الاقتراحات",
       "type": "toggle"
      }
     ]
    }
   ]
  },
  {
   "id": "azkar",
   "label": "الأذكار",
   "group": "المجتمع",
   "icon": "gift",
   "desc": "أذكار دورية وتسبيح",
   "cards": [
    {
     "title": "الأذكار",
     "toggle": {
      "key": "azkar_enabled",
      "label": "تفعيل الأذكار",
      "type": "toggle"
     },
     "fields": [
      {
       "key": "azkar_channel",
       "label": "قناة الأذكار",
       "type": "channel"
      },
      {
       "key": "azkar_minutes",
       "label": "التكرار",
       "type": "select",
       "options": [
        [
         "30",
         "كل نصف ساعة"
        ],
        [
         "60",
         "كل ساعة"
        ],
        [
         "180",
         "كل 3 ساعات"
        ],
        [
         "720",
         "كل 12 ساعة"
        ]
       ],
       "default": "60"
      }
     ]
    }
   ]
  }
 ]
};
