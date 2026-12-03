/** Compare Horizon's relationship paths with the schema visible to this credential. */
import { invoke, withJdoReadSession } from "../lib/mcp/jdoOperations";
import { resolveSalesforceAccessToken } from "./lib/resolveSfToken";

const fields: Record<string, string[]> = {
  Account: ["Id", "Name", "OwnerId", "LastActivityDate"],
  Contact: ["Id", "Name", "AccountId"],
  PersonLifeEvent: ["EventType", "EventDate", "EventDescription", "PrimaryPersonId", "OwnerId"],
  FinServ__LifeEvent__c: ["FinServ__Client__c", "FinServ__EventType__c", "FinServ__EventDate__c", "FinServ__DiscussionNote__c"],
  Task: ["Id", "Subject", "ActivityDate", "AccountId", "IsClosed", "OwnerId"],
  Opportunity: ["Id", "Name", "StageName", "CloseDate", "AccountId", "IsClosed", "OwnerId"],
  FinServ__FinancialAccount__c: ["FinServ__PrimaryOwner__c", "FinServ__Balance__c", "FinServ__Status__c", "FinServ__FinancialAccountType__c"],
  FinServ__FinancialGoal__c: ["FinServ__Household__c", "FinServ__PrimaryOwner__c", "FinServ__ActualValue__c", "FinServ__TargetValue__c"],
};

async function main() {
  const {access_token} = await resolveSalesforceAccessToken();
  const context = await invoke("platform.salesforce-api-context", "get_data_and_tooling_api_context",
    {objectName: Object.keys(fields).join(",")}, access_token).catch(() => null) as {typeInformation?: Record<string,unknown>} | null;
  let coreMissing = false;
  const milestones: string[] = [];
  await withJdoReadSession(async () => {
    for (const [object, expected] of Object.entries(fields)) {
      const contract = context?.typeInformation?.[object];
      const hasContext = !!contract && !/no context found/i.test(String(contract));
      const schema = await invoke("platform.sobject-reads", "getObjectSchema", {objects:object}, access_token)
        .catch(() => null) as {details?: {name:string;fields:{name:string}[]}[]} | null;
      const actual = schema?.details?.find(row => row.name === object)?.fields;
      const missing = expected.filter(name => !actual?.some(field => field.name === name));
      console.log(JSON.stringify({object, apiContext:hasContext, schemaAvailable:!!actual, missing}));
      if (object === "PersonLifeEvent" || object === "FinServ__LifeEvent__c") {
        if (!missing.length) milestones.push(object);
      } else if (!object.startsWith("FinServ__") && missing.length) coreMissing = true;
    }
  });
  process.exitCode = coreMissing || !milestones.length ? 1 : 0;
}

main().catch(() => {console.error("MCP field mapping check could not complete.");process.exitCode=1;});
