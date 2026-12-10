"use strict";
/* Derived wrapper for the pinned ffish 0.7.10 classic Emscripten output.
 * The private Module scope avoids collisions. Three dynamic function factories
 * use ordinary closures so the PC route can keep a no-JavaScript-eval CSP.
 * The unmodified upstream file and required notices are still shipped.
 */
const fs=require("node:fs");
let src=fs.readFileSync(process.argv[2],"utf8");
const changes=[
 [/function createNamedFunction\(name,body\)\{.*?\}\s*(?=function extendError\()/gs,
  'function createNamedFunction(name,body){name=makeLegalFunctionName(name);var f=function(){"use strict";return body.apply(this,arguments)};Object.defineProperty(f,"name",{value:name});return f}'],
 [/function makeDynCaller\(dynCall\)\{.*?\}\s*(?=var dc=Module\["dynCall_"\+signature\])/gs,
  'function makeDynCaller(dynCall){var f=function(){var args=[rawFunction];for(var i=1;i<signature.length;i++)args.push(arguments[i-1]);return dynCall.apply(undefined,args)};Object.defineProperty(f,"name",{value:"dynCall_"+signature+"_"+rawFunction});return f}'],
 [/function craftInvokerFunction\(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc\)\{.*?\}\s*(?=function __embind_register_class_function\()/gs,
  `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
   var argCount=argTypes.length;
   if(argCount<2)throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!");
   var isMethod=argTypes[1]!==null&&classType!==null,needsStack=false;
   for(var i=1;i<argCount;i++){
    if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){needsStack=true;break;}
   }
   var f=function(){
    if(arguments.length!==argCount-2)throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+(argCount-2)+" args!");
    var stack=needsStack?[]:null,args=[cppTargetFunc],wired=[];
    var start=isMethod?1:2;
    for(var i=start;i<argCount;i++){
     var value=argTypes[i].toWireType(stack,i===1?this:arguments[i-2]);
     args.push(value);wired[i]=value;
    }
    var result=cppInvokerFunc.apply(undefined,args);
    if(needsStack)runDestructors(stack);
    else for(var i=start;i<argCount;i++){
     var destructor=argTypes[i].destructorFunction;
     if(destructor!==null)destructor(wired[i]);
    }
    if(argTypes[0].name!=="void")return argTypes[0].fromWireType(result);
   };
   Object.defineProperty(f,"name",{value:makeLegalFunctionName(humanName)});
   return f;
  }`]
];
for(const [match,replace] of changes){
 const found=[...src.matchAll(match)];
 if(found.length!==1||!/new Function\(|new_\(Function,/.test(found[0][0]))throw Error("Unsupported pinned Emscripten wrapper");
 src=src.replace(match,replace);
}
if(/\bnew Function\(|\bnew_\(Function,|\beval\(/.test(src))throw Error("Dynamic evaluation left in ffish browser asset");
fs.writeFileSync(process.argv[3],"(function(Module){\n"+src+"\n})(window.SchachNovaFFishModule);\n");
