import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Find where the inspection FormListCard ends (the last FormListCard in the list)
inspection_card_end = code.find("onPress={() => setActiveView('inspection')}\n          />")
if inspection_card_end == -1:
    inspection_card_end = code.find("setActiveView('inspection')}")
    
print("inspection_card_end index:", inspection_card_end)
print("Context around it:")
# Find the /> that closes this FormListCard
close_tag = code.find("/>", inspection_card_end)
print(repr(code[inspection_card_end:close_tag+3]))

# Print the context after the inspection card
print("\nCode after inspection card:")
print(repr(code[close_tag+3:close_tag+100]))
