// Settings the dashboard shows. The bot has the same list in bot/settings_schema.json (a test keeps them equal).
export type Field = { key: string; label: string; type: "channel" | "voice" | "category" | "role" | "toggle" | "number" | "select" | "textarea" | "list" | "replies"; hint?: string; min?: number; max?: number; default?: unknown; vars?: boolean; options?: string[][] };
export type Card = { title: string; fields: Field[]; toggle?: Field; note?: string };
export type Section = { id: string; label: string; group: string; icon: string; desc: string; cards: Card[] };
export const BOT_SETTINGS: { version: number; sections: Section[] } = {
 "version": 2,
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
    }
   ]
  }
 ]
};
